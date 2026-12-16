import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { buildApp } from "./app.mjs";

const clinic = "10000000-0000-4000-8000-000000000001";
const otherClinic = "10000000-0000-4000-8000-000000000002";
const user = "90000000-0000-4000-8000-000000000001";
const doctorUser = "90000000-0000-4000-8000-000000000002";
const patient = "20000000-0000-4000-8000-000000000001";
const patient2 = "20000000-0000-4000-8000-000000000002";
const foreignPatient = "20000000-0000-4000-8000-000000000003";
const doctor = "30000000-0000-4000-8000-000000000001";
const doctor2 = "30000000-0000-4000-8000-000000000002";
let db;

async function save(overrides = {}) {
  const values = {
    clinic, id: null, version: null, patient, doctor,
    start: "2099-01-05T09:00:00Z", duration: 30, status: "scheduled", reason: "Test visit", ...overrides,
  };
  const result = await db.query("select public.clinic_appointment_save($1,$2,$3,$4,$5,$6,$7,$8,$9) as id",
    [values.clinic, values.id, values.version, values.patient, values.doctor, values.start, values.duration, values.status, values.reason]);
  return result.rows[0].id;
}
const status = (id, version, next) => db.query("select public.clinic_appointment_status($1,$2,$3,$4)", [clinic, id, version, next]);
async function expectError(action, code) {
  await db.exec("savepoint expected_error");
  await assert.rejects(action, (error) => error.code === code);
  await db.exec("rollback to savepoint expected_error");
}
async function legacy({ start = "2001-01-05T09:00:00Z", state = "scheduled", duration = null } = {}) {
  await db.exec("reset role");
  const result = await db.query(`insert into public.appointments
    (clinic_id,patient_id,doctor_id,appointment_date,status,duration_minutes)
    values ($1,$2,$3,$4,$5,$6) returning id`, [clinic, patient, doctor, start, state, duration]);
  await db.exec("set local role authenticated");
  return result.rows[0].id;
}

describe("appointment database scheduling rules", () => {
  before(async () => {
    db = new PGlite();
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create table public.clinics (id uuid primary key);
      create table public.clinic_members (clinic_id uuid, user_id uuid, role text);
      create table public.patients (id uuid primary key, clinic_id uuid, full_name text, patient_number text, phone text);
      create table public.doctors (id uuid primary key, clinic_id uuid, full_name text, specialization text);
      create table public.appointments (
        id uuid primary key default gen_random_uuid(), clinic_id uuid not null,
        patient_id uuid not null, doctor_id uuid, appointment_date timestamptz not null,
        status text not null default 'scheduled' check(status in ('scheduled','completed','cancelled')),
        reason text
      );
      grant all on public.appointments to authenticated;
      insert into public.clinics values ('${clinic}'),('${otherClinic}');
      insert into public.clinic_members values ('${clinic}','${user}','receptionist'),('${clinic}','${doctorUser}','doctor');
      insert into public.patients values
        ('${patient}','${clinic}','Test Patient One','PT0001','0700000001'),
        ('${patient2}','${clinic}','Test Patient Two','PT0002','0700000002'),
        ('${foreignPatient}','${otherClinic}','Other Clinic Patient','PT0001',null);
      insert into public.doctors values
        ('${doctor}','${clinic}','Test Doctor One','General'),
        ('${doctor2}','${clinic}','Test Doctor Two','General');
    `);
    await db.exec(await readFile(new URL("../supabase/existing_clinic_appointments.sql", import.meta.url), "utf8"));
  });
  after(async () => { await db?.close(); });
  beforeEach(async () => {
    await db.exec("begin");
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    await db.exec("set local role authenticated");
  });
  afterEach(async () => { await db.exec("rollback"); });

  test("prevents doctor and patient overlaps, but allows exact end boundaries", async () => {
    await save();
    await expectError(() => save({ patient: patient2, start: "2099-01-05T09:15:00Z" }), "23P01");
    await expectError(() => save({ doctor: doctor2, start: "2099-01-05T09:15:00Z" }), "23P01");
    await save({ patient: patient2, start: "2099-01-05T09:30:00Z" });
    await save({ doctor: doctor2, start: "2099-01-05T09:30:00Z" });
  });

  test("checks appointment versions and excludes the edited appointment from conflicts", async () => {
    const id = await save();
    await save({ id, version: 1, duration: 45 });
    await expectError(() => save({ id, version: 1, duration: 60 }), "40001");
    await save({ id, version: 2, start: "2099-01-05T10:00:00Z" });
  });

  test("rejects cross-clinic patients, foreign clinics, and doctor writes", async () => {
    await expectError(() => save({ patient: foreignPatient }), "22023");
    await expectError(() => save({ clinic: otherClinic }), "42501");
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [doctorUser]);
    await expectError(() => save(), "42501");
    const result = await db.query("select * from public.clinic_appointment_list($1,$2,$3)", [clinic, "2099-01-05T00:00Z", "2099-01-06T00:00Z"]);
    assert.equal(result.rows.length, 0);
  });

  test("does not allow direct table writes to bypass scheduling checks", async () => {
    await expectError(() => db.query("insert into public.appointments (clinic_id, patient_id, doctor_id, appointment_date) values ($1,$2,$3,now())", [clinic, patient, doctor]), "42501");
  });

  test("preserves unknown durations, blocks unsafe bookings, and allows cancellation", async () => {
    const id = await legacy();
    await expectError(() => save(), "23P01");
    await status(id, 1, "cancelled");
    await save();
  });

  test("allows legacy duration repair without inventing an end time", async () => {
    const id = await legacy();
    await save({ id, version: 1, start: "2001-01-05T09:00:00Z", duration: 30 });
    await save();
  });

  test("enforces the visit lifecycle, terminal states and stale status versions", async () => {
    const id = await legacy({ duration: 30 });
    await expectError(() => status(id, 1, "completed"), "22023");
    await status(id, 1, "checked_in");
    await expectError(() => status(id, 1, "in_progress"), "40001");
    await status(id, 2, "in_progress");
    await status(id, 3, "completed");
    await expectError(() => status(id, 4, "scheduled"), "22023");
  });

  test("rejects past bookings and future check-in, and validates duration", async () => {
    await expectError(() => save({ start: "2001-01-05T09:00:00Z" }), "22023");
    await expectError(() => save({ duration: 0 }), "22023");
    await expectError(() => save({ duration: 481 }), "22023");
    const id = await save();
    await expectError(() => status(id, 1, "checked_in"), "22023");
  });

  test("searches clinic-scoped directory fields without interpreting search syntax", async () => {
    const result = await db.query("select * from public.clinic_appointment_options($1,'patients','PT0002')", [clinic]);
    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].id, patient2);
    const literal = await db.query("select * from public.clinic_appointment_options($1,'patients','%')", [clinic]);
    assert.equal(literal.rows.length, 0);
    await expectError(() => db.query("select * from public.clinic_appointment_options($1,'patients','')", [otherClinic]), "42501");
  });

  test("booking, loading, rescheduling and cancelling persist through the Node API", async (t) => {
    const app = buildApp({
      url: "https://example.invalid", key: "test-key", logger: false,
      clientFactory: () => ({
        auth: { getUser: async () => ({ data: { user: { id: user } }, error: null }) },
        rpc: (name, args) => {
          const query = async (from, to) => {
            const bindings = Object.keys(args).map((key, index) => `${key} => $${index + 1}`).join(",");
            const paging = from === undefined ? "" : ` offset ${from} limit ${to - from + 1}`;
            const result = await db.query(`select * from public.${name}(${bindings})${paging}`, Object.values(args));
            const data = ["clinic_appointment_save", "clinic_appointment_status"].includes(name) ? result.rows[0][name] : result.rows;
            return { data, error: null };
          };
          return {
            then: (resolve, reject) => query().then(resolve, reject),
            range: (from, to) => query(from, to),
          };
        },
      }),
    });
    t.after(() => app.close());
    const headers = { authorization: "Bearer synthetic-test-token" };
    const path = `/api/clinics/${clinic}/appointments`;
    const payload = {
      patient_id: patient, doctor_id: doctor, appointment_date: "2099-01-05T09:00:00Z",
      duration_minutes: 30, status: "scheduled", reason: "Test visit",
    };
    const created = await app.inject({ method: "POST", url: path, headers, payload });
    assert.equal(created.statusCode, 201);
    const { id } = created.json();
    const list = await app.inject({ url: `${path}?from=2099-01-05T00:00:00Z&to=2099-01-06T00:00:00Z`, headers });
    assert.equal(list.statusCode, 200);
    assert.equal(list.json().appointments[0].patient_number, "PT0001");
    const updated = await app.inject({ method: "POST", url: path, headers, payload: {
      ...payload, id, schedule_version: 1, appointment_date: "2099-01-05T10:00:00Z",
    } });
    assert.equal(updated.statusCode, 200);
    const cancelled = await app.inject({ method: "POST", url: `${path}/${id}/status`, headers, payload: { schedule_version: 2, status: "cancelled" } });
    assert.equal(cancelled.statusCode, 200);
    const persisted = await db.query("select * from public.clinic_appointment_list($1,$2,$3)", [clinic, "2099-01-05T00:00Z", "2099-01-06T00:00Z"]);
    assert.equal(persisted.rows.length, 1);
    assert.equal(persisted.rows[0].status, "cancelled");
    assert.equal(persisted.rows[0].schedule_version, 3);
    assert.equal(new Date(persisted.rows[0].appointment_date).toISOString(), "2099-01-05T10:00:00.000Z");
  });
});
