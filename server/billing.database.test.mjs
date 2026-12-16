import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { buildApp } from "./app.mjs";

const clinic = "10000000-0000-4000-8000-000000000001";
const otherClinic = "10000000-0000-4000-8000-000000000002";
const user = "90000000-0000-4000-8000-000000000001";
const doctorUser = "90000000-0000-4000-8000-000000000002";
const patient = "20000000-0000-4000-8000-000000000001";
const foreignPatient = "20000000-0000-4000-8000-000000000002";
const service = "30000000-0000-4000-8000-000000000001";
const freeService = "30000000-0000-4000-8000-000000000002";
const inactiveService = "30000000-0000-4000-8000-000000000003";
const foreignService = "30000000-0000-4000-8000-000000000004";
const legacyInvoice = "40000000-0000-4000-8000-000000000001";
const defaultItems = [{ service_id: service, quantity: 3, expected_unit_price: "100.05" }];
let db;
async function create({ clinicId = clinic, patientId = patient, key = randomUUID(), items = defaultItems } = {}) {
  const result = await db.query("select public.clinic_billing_create($1,$2,$3,$4) as id", [clinicId, key, patientId, JSON.stringify(items)]);
  return result.rows[0].id;
}
async function pay(invoice, { amount = "100.05", method = "cash", reference = "", key = randomUUID() } = {}) {
  const result = await db.query("select public.clinic_billing_payment($1,$2,$3,$4,$5,$6) as id", [clinic, invoice, key, amount, method, reference]);
  return result.rows[0].id;
}
async function detail(id) {
  return (await db.query("select public.clinic_billing_detail($1,$2) as detail", [clinic, id])).rows[0].detail;
}
async function expectError(action, code) {
  await db.exec("savepoint expected_error");
  await assert.rejects(action, (error) => error.code === code);
  await db.exec("rollback to savepoint expected_error");
}

describe("billing ledger and invoice rules", () => {
  before(async () => {
    db = new PGlite();
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create table public.clinics (id uuid primary key, name text not null, email text, phone text, address text);
      create table public.clinic_members (clinic_id uuid, user_id uuid, role text);
      create table public.patients (id uuid primary key, clinic_id uuid, full_name text, patient_number text, phone text);
      create table public.services (id uuid primary key, clinic_id uuid, name text, description text, price numeric, is_active boolean);
      create table public.invoices (
        id uuid primary key default gen_random_uuid(), clinic_id uuid not null, patient_id uuid not null,
        invoice_number text unique not null, total_amount numeric(12,2) not null,
        status text not null default 'unpaid' check (status in ('unpaid','paid')),
        issued_at timestamptz not null default now()
      );
      grant all on public.invoices to authenticated;
      insert into public.clinics values ('${clinic}','Test Clinic',null,null,'Test address'),('${otherClinic}','Other Clinic',null,null,null);
      insert into public.clinic_members values ('${clinic}','${user}','receptionist'),('${clinic}','${doctorUser}','doctor');
      insert into public.patients values ('${patient}','${clinic}','Test Patient','PT0001',null),('${foreignPatient}','${otherClinic}','Other Patient','PT0001',null);
      insert into public.services values
        ('${service}','${clinic}','Consultation',null,100.05,true),
        ('${freeService}','${clinic}','Free review',null,0,true),
        ('${inactiveService}','${clinic}','Old service',null,10,false),
        ('${foreignService}','${otherClinic}','Other service',null,10,true);
      insert into public.invoices (id,clinic_id,patient_id,invoice_number,total_amount,status)
        values ('${legacyInvoice}','${clinic}','${patient}','INV000001',250,'paid');
    `);
    await db.exec(await readFile(new URL("../supabase/existing_clinic_billing.sql", import.meta.url), "utf8"));
  });
  after(async () => { await db?.close(); });
  beforeEach(async () => {
    await db.exec("begin");
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    await db.exec("set local role authenticated");
  });
  afterEach(async () => { await db.exec("rollback"); });

  test("computes exact totals and balances and avoids historical invoice numbers", async () => {
    const id = await create();
    const result = await detail(id);
    assert.equal(result.invoice.total_amount, "300.15");
    assert.equal(result.invoice.balance, "300.15");
    assert.equal(result.items[0].line_total, "300.15");
    assert.notEqual(result.invoice.invoice_number, "INV000001");
    await pay(id, { amount: "0.10" });
    const paid = await detail(id);
    assert.equal(paid.invoice.paid_amount, "0.10");
    assert.equal(paid.invoice.balance, "300.05");
    assert.equal(paid.invoice.status, "partially_paid");
  });

  test("invoice retries are idempotent and changed payloads cannot reuse a key", async () => {
    const key = randomUUID();
    const id = await create({ key });
    assert.equal(await create({ key }), id);
    await expectError(() => create({ key, items: [{ ...defaultItems[0], quantity: 1 }] }), "40001");
  });

  test("payment retries do not duplicate funds, even after full payment", async () => {
    const id = await create();
    const key = randomUUID();
    const paymentId = await pay(id, { amount: "300.15", key });
    assert.equal(await pay(id, { amount: "300.15", key }), paymentId);
    const result = await detail(id);
    assert.equal(result.invoice.status, "paid");
    assert.equal(result.invoice.balance, "0.00");
    assert.equal(result.payments.length, 1);
    await expectError(() => pay(id, { amount: "1.00", key }), "40001");
    await expectError(() => pay(id, { amount: "0.01" }), "22023");
  });

  test("rejects overpayments, imprecise amounts and zero or negative payments", async () => {
    const id = await create();
    for (const amount of ["300.16", "0", "-1", "1.001", "NaN"]) await expectError(() => pay(id, { amount }), "22023");
    assert.equal((await detail(id)).payments.length, 0);
  });

  test("rejects stale catalogue prices, inactive services and cross-clinic records", async () => {
    await expectError(() => create({ items: [{ ...defaultItems[0], expected_unit_price: "100.00" }] }), "40001");
    await expectError(() => create({ items: [{ service_id: inactiveService, quantity: 1, expected_unit_price: "10" }] }), "22023");
    await expectError(() => create({ items: [{ service_id: foreignService, quantity: 1, expected_unit_price: "10" }] }), "22023");
    await expectError(() => create({ patientId: foreignPatient }), "22023");
    await expectError(() => create({ clinicId: otherClinic }), "42501");
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [doctorUser]);
    await expectError(() => create(), "42501");
    await expectError(() => db.query("select public.clinic_billing_detail($1,$2)", [clinic, legacyInvoice]), "42501");
  });

  test("keeps historical payment and balance information unknown", async () => {
    const result = await detail(legacyInvoice);
    assert.equal(result.invoice.managed, false);
    assert.equal(result.invoice.status, "paid");
    assert.equal(result.invoice.balance, null);
    assert.equal(result.invoice.paid_amount, null);
    assert.equal(result.items, null);
    assert.equal(result.payments, null);
    await expectError(() => pay(legacyInvoice), "22023");
  });

  test("preserves invoice snapshots when clinic, patient or catalogue details change", async () => {
    const id = await create();
    await db.exec("reset role");
    await db.query("update public.clinics set name='Changed clinic',email='new@example.invalid' where id=$1", [clinic]);
    await db.query("update public.patients set full_name='Changed patient' where id=$1", [patient]);
    await db.query("update public.services set name='Changed service',price=999 where id=$1", [service]);
    await db.exec("set local role authenticated");
    const result = await detail(id);
    assert.equal(result.clinic.name, "Test Clinic");
    assert.equal(result.clinic.email, null);
    assert.equal(result.invoice.patient_name, "Test Patient");
    assert.equal(result.items[0].description, "Consultation");
    assert.equal(result.items[0].unit_price, "100.05");
  });

  test("zero-value invoices are paid without creating fictitious payment records", async () => {
    const id = await create({ items: [{ service_id: freeService, quantity: 1, expected_unit_price: "0.00" }] });
    const result = await detail(id);
    assert.equal(result.invoice.status, "paid");
    assert.equal(result.invoice.balance, "0.00");
    assert.equal(result.payments.length, 0);
  });

  test("prevents direct public-client writes to invoice headers and payment ledger", async () => {
    await expectError(() => db.query("update public.invoices set total_amount=0 where id=$1", [legacyInvoice]), "42501");
    await expectError(() => db.exec("delete from public.billing_payments"), "42501");
  });

  test("the Node API creates an invoice and records a persisted partial payment", async (t) => {
    const app = buildApp({
      url: "https://example.invalid", key: "test-key", logger: false,
      clientFactory: () => ({
        auth: { getUser: async () => ({ data: { user: { id: user } }, error: null }) },
        rpc: (name, args) => {
          const query = async (from, to) => {
            const bindings = Object.keys(args).map((key, index) => `${key} => $${index + 1}`).join(",");
            const values = Object.values(args).map((value) => Array.isArray(value) ? JSON.stringify(value) : value);
            const paging = from === undefined ? "" : ` offset ${from} limit ${to - from + 1}`;
            const result = await db.query(`select * from public.${name}(${bindings})${paging}`, values);
            return { data: ["clinic_billing_list", "clinic_billing_options"].includes(name) ? result.rows : result.rows[0][name], error: null };
          };
          return { then: (resolve, reject) => query().then(resolve, reject), range: (from, to) => query(from, to) };
        },
      }),
    });
    t.after(() => app.close());
    const headers = { authorization: "Bearer synthetic-test-token" };
    const base = `/api/clinics/${clinic}/billing`;
    const created = await app.inject({ method: "POST", url: `${base}/invoices`, headers, payload: { request_key: randomUUID(), patient_id: patient, items: defaultItems } });
    assert.equal(created.statusCode, 201);
    const { id } = created.json();
    const payment = await app.inject({ method: "POST", url: `${base}/invoices/${id}/payments`, headers, payload: { request_key: randomUUID(), amount: "100.05", method: "card", reference: "TEST-REFERENCE" } });
    assert.equal(payment.statusCode, 201);
    const response = await app.inject({ url: `${base}/invoices/${id}`, headers });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().invoice.balance, "200.10");
    assert.equal(response.json().payments[0].reference, "TEST-REFERENCE");
    const from = new Date(Date.now() - 86400000).toISOString();
    const to = new Date(Date.now() + 86400000).toISOString();
    const list = await app.inject({ url: `${base}/invoices?${new URLSearchParams({ from, to })}`, headers });
    assert.equal(list.statusCode, 200);
    assert.equal(list.json().invoices.find((invoice) => invoice.id === id).paid_amount, "100.05");
  });
});
