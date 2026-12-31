import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const clinic = "10000000-0000-4000-8000-000000000001";
const otherClinic = "10000000-0000-4000-8000-000000000002";
const admin = "90000000-0000-4000-8000-000000000001";
const doctorUser = "90000000-0000-4000-8000-000000000002";
const receptionist = "90000000-0000-4000-8000-000000000003";
const owner = "90000000-0000-4000-8000-000000000004";
const patient = "20000000-0000-4000-8000-000000000001";
const doctor = "30000000-0000-4000-8000-000000000001";
const service = "40000000-0000-4000-8000-000000000001";
const appointment = "50000000-0000-4000-8000-000000000001";
let db;
const actor = async (id) => db.query("select set_config('request.jwt.claim.sub',$1,true)", [id]);
async function failure(operation, code = "42501", database = db) {
  await database.exec("savepoint expected_error");
  await assert.rejects(operation, (error) => error.code === code);
  await database.exec("rollback to savepoint expected_error");
}
async function definitions() {
  return (await db.query("select public.clinic_access_definitions($1) as value", [clinic])).rows[0].value;
}
async function changeRolePermissions(role, permissions) {
  const current = await definitions();
  current.roles[role] = permissions;
  await db.query("select public.clinic_access_save($1,$2,$3)", [clinic, current.version, JSON.stringify(current.roles)]);
}
async function defaultPermissions(role) {
  await db.exec("reset role");
  const result = await db.query("select public.clinic_default_permissions($1) as value", [role]);
  await db.exec("set local role authenticated");
  return result.rows[0].value;
}
async function createDatabase(roleType = "text", customRoles = false) {
    const database = new PGlite();
    await database.exec(`
      create role anon; create role authenticated;
      create schema auth;
      grant usage on schema auth to authenticated,anon;
      create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',invited_at timestamptz,last_sign_in_at timestamptz,email_confirmed_at timestamptz);
      create table public.clinics(id uuid primary key,name text,email text,phone text,address text);
      create table public.profiles(id uuid primary key,full_name text);
      create type public.clinic_staff_role_type as enum('owner','admin','doctor','receptionist');
      create table public.clinic_members(clinic_id uuid,user_id uuid,role ${roleType});
      create table public.patients(id uuid primary key default gen_random_uuid(),clinic_id uuid,full_name text,patient_number text,phone text);
      create table public.doctors(id uuid primary key default gen_random_uuid(),clinic_id uuid,full_name text,specialization text);
      create table public.services(id uuid primary key,clinic_id uuid,name text,description text,price numeric,is_active boolean);
      create table public.appointments(id uuid primary key default gen_random_uuid(),clinic_id uuid,patient_id uuid,doctor_id uuid,appointment_date timestamptz,status text default 'scheduled',reason text);
      create table public.invoices(id uuid primary key default gen_random_uuid(),clinic_id uuid,patient_id uuid,invoice_number text unique,total_amount numeric(12,2),status text default 'unpaid',issued_at timestamptz default now());
      grant all on all tables in schema public to authenticated,anon;
      insert into public.clinics values('${clinic}','Demo Clinic',null,null,null),('${otherClinic}','Other Clinic',null,null,null);
      insert into auth.users(id,email,raw_user_meta_data) values('${admin}','admin@example.invalid','{"full_name":"Admin"}'),
        ('${doctorUser}','doctor@example.invalid','{"full_name":"Doctor","role":"admin"}'),('${receptionist}','reception@example.invalid','{}'),('${owner}','owner@example.invalid','{}');
      insert into public.clinic_members values('${clinic}','${admin}','admin'),('${clinic}','${doctorUser}','doctor'),('${clinic}','${receptionist}','receptionist'),('${clinic}','${owner}','owner'),('${otherClinic}','${doctorUser}','admin');
      insert into public.patients values('${patient}','${clinic}','Demo Patient','PT0001',null);
      insert into public.doctors values('${doctor}','${clinic}','Demo Doctor','General');
      insert into public.services values('${service}','${clinic}','Consultation',null,100,true);
      insert into public.appointments(id,clinic_id,patient_id,doctor_id,appointment_date,status) values('${appointment}','${clinic}','${patient}','${doctor}','2001-01-05T09:00Z','scheduled');
      create policy broad_patients on public.patients for all to public using(true) with check(true);
      create policy broad_doctors on public.doctors for all to public using(true) with check(true);
      create policy broad_services on public.services for all to public using(true) with check(true);
    `);
    for (const script of ["patient_numbering", "appointments", "billing", "access", "self_registration", ...(customRoles ? ["roles"] : [])]) {
      await database.exec(await readFile(new URL(`../supabase/existing_clinic_${script}.sql`, import.meta.url), "utf8"));
    }
    return database;
}
describe("clinic staff and action permissions", () => {
  before(async () => { db = await createDatabase(); });
  after(async () => db?.close());
  beforeEach(async () => { await db.exec("begin"); await actor(admin); await db.exec("set local role authenticated"); });
  afterEach(async () => db.exec("rollback"));

  test("authentication metadata cannot grant administrator access, and staff reads are clinic-scoped", async () => {
    await actor(doctorUser);
    const me = (await db.query("select public.clinic_access_me($1) as value", [clinic])).rows[0].value;
    assert.equal(me.role, "doctor");
    assert.ok(!me.permissions.includes("settings.view"));
    await failure(() => db.query("select public.clinic_staff_list($1)", [clinic]));
    await failure(() => db.query("select public.clinic_access_definitions($1)", [clinic]));
    await actor(admin);
    await failure(() => db.query("select public.clinic_staff_list($1)", [otherClinic]));
    const staff = (await db.query("select public.clinic_staff_list($1) as value", [clinic])).rows[0].value.staff;
    assert.equal(staff.find((entry) => entry.user_id === doctorUser).email, "doctor@example.invalid");
  });
  test("role permissions override broad directory policies and allow independently granted creates", async () => {
    const permissions = await defaultPermissions("doctor");
    await actor(doctorUser);
    await failure(() => db.query("insert into public.patients(clinic_id,full_name) values($1,'Denied')", [clinic]));
    await actor(admin);
    await changeRolePermissions("doctor", [...permissions, "patients.create"]);
    await actor(doctorUser);
    const created = await db.query("insert into public.patients(clinic_id,full_name) values($1,'Allowed') returning patient_number", [clinic]);
    assert.equal(created.rows[0].patient_number, "PT0002");
    assert.equal((await db.query("select * from public.get_patient_numbering($1)", [clinic])).rows[0].preview, "PT0003");
    const updated = await db.query("update public.doctors set full_name='Denied' where id=$1 returning id", [doctor]);
    assert.equal(updated.rows.length, 0);
    assert.equal((await db.query("select full_name from public.doctors where id=$1", [doctor])).rows[0].full_name, "Demo Doctor");
  });
  test("permissions reject escalation, missing view dependencies and stale edits", async () => {
    assert.equal((await db.query("select public.clinic_can($1,null) as allowed", [clinic])).rows[0].allowed, false);
    const current = await definitions();
    await failure(() => db.query("select public.clinic_access_save($1,$2,$3)", [clinic, 1, JSON.stringify({ ...current.roles, doctor: ["settings.view"] })]), "22023");
    await failure(() => db.query("select public.clinic_access_save($1,$2,$3)", [clinic, 1, JSON.stringify({ ...current.roles, doctor: ["patients.create"] })]), "22023");
    await failure(() => db.query("select public.clinic_access_save($1,$2,$3)", [clinic, 1, JSON.stringify({ ...current.roles, doctor: ["dashboard.view"] })]), "22023");
    await changeRolePermissions("doctor", ["patients.view"]);
    await failure(() => db.query("select public.clinic_access_save($1,$2,$3)", [clinic, 1, JSON.stringify(current.roles)]), "40001");
    await actor(doctorUser);
    assert.equal((await db.query("select public.clinic_can($1,'dashboard.view') as allowed", [clinic])).rows[0].allowed, false);
  });
  test("clinic selection and admin settings work without legacy allow policies, and revoked views hide records", async () => {
    assert.equal((await db.query("select name from public.clinics")).rows.length, 1);
    assert.equal((await db.query("update public.clinics set phone='0110000000' where id=$1 returning id", [clinic])).rows.length, 1);
    assert.equal((await db.query("update public.services set price=125 where id=$1 returning id", [service])).rows.length, 1);
    await actor(doctorUser);
    assert.equal((await db.query("select * from public.appointments")).rows.length, 1);
    assert.equal((await db.query("select * from public.services")).rows.length, 0);
    await actor(admin);
    await changeRolePermissions("doctor", []);
    await actor(doctorUser);
    for (const table of ["patients", "doctors", "appointments", "invoices"]) {
      assert.equal((await db.query(`select * from public.${table}`)).rows.length, 0, table);
    }
    assert.equal((await db.query("select c.name from public.clinic_members m join public.clinics c on c.id=m.clinic_id where m.user_id=auth.uid() and c.id=$1", [clinic])).rows.length, 1);
    assert.equal((await db.query("update public.clinics set phone='Denied' where id=$1 returning id", [clinic])).rows.length, 0);
  });
  test("billing readers cannot move services into another clinic where they are administrators", async () => {
    await changeRolePermissions("doctor", [...await defaultPermissions("doctor"), "billing.view"]);
    await actor(doctorUser);
    const updated = await db.query("update public.services set clinic_id=$1 where id=$2 returning id", [otherClinic, service]);
    assert.equal(updated.rows.length, 0);
    assert.equal((await db.query("select clinic_id from public.services where id=$1", [service])).rows[0].clinic_id, clinic);
  });
  test("role changes apply immediately without changing Authentication metadata, while owner and own-role changes are blocked", async () => {
    await db.query("select public.clinic_staff_role($1,$2,'receptionist')", [clinic, doctorUser]);
    await failure(() => db.query("select public.clinic_staff_role($1,$2,'doctor')", [clinic, owner]));
    await failure(() => db.query("select public.clinic_staff_role($1,$2,'doctor')", [clinic, admin]));
    await actor(doctorUser);
    const me = (await db.query("select public.clinic_access_me($1) as value", [clinic])).rows[0].value;
    assert.equal(me.role, "receptionist");
    assert.ok(me.permissions.includes("billing.pay"));
    assert.ok(!me.permissions.includes("settings.view"));
    await failure(() => db.query("update public.clinic_members set role='admin' where user_id=auth.uid()"));
  });
  test("appointment workflow permission is distinct from booking and editing", async () => {
    await changeRolePermissions("doctor", [...await defaultPermissions("doctor"), "appointments.status"]);
    await actor(doctorUser);
    await db.query("select public.clinic_appointment_status($1,$2,1,'cancelled')", [clinic, appointment]);
    await failure(() => db.query("select public.clinic_appointment_save($1,null,null,$2,$3,'2099-01-05T09:00Z',30,'scheduled','')", [clinic, patient, doctor]));
    await failure(() => db.query("select public.access_appointment_status($1,$2,2,'cancelled')", [clinic, appointment]));
  });
  test("billing view does not imply invoice creation or payment permissions", async () => {
    const permissions = [...await defaultPermissions("doctor"), "billing.view"];
    await changeRolePermissions("doctor", permissions);
    const items = JSON.stringify([{ service_id: service, quantity: 1, expected_unit_price: "100.00" }]);
    await actor(doctorUser);
    await failure(() => db.query("select public.clinic_billing_create($1,$2,$3,$4)", [clinic, randomUUID(), patient, items]));
    await actor(admin);
    await changeRolePermissions("doctor", [...permissions, "billing.create"]);
    await actor(doctorUser);
    const id = (await db.query("select public.clinic_billing_create($1,$2,$3,$4) as id", [clinic, randomUUID(), patient, items])).rows[0].id;
    await failure(() => db.query("select public.clinic_billing_payment($1,$2,$3,'1.00','cash','')", [clinic, id, randomUUID()]));
    await actor(admin);
    await changeRolePermissions("doctor", [...permissions, "billing.create", "billing.pay"]);
    await actor(doctorUser);
    await db.query("select public.clinic_billing_payment($1,$2,$3,'1.00','cash','')", [clinic, id, randomUUID()]);
  });
  test("invitations reconcile an invited Authentication identity once without resending or self-demotion", async () => {
    const key = randomUUID(), newUser = randomUUID();
    const prepare = async (role = "receptionist") => (await db.query("select public.clinic_staff_invite_prepare($1,'new@example.invalid',$2,$3) as value", [clinic, role, key])).rows[0].value;
    const invitation = await prepare();
    assert.equal(invitation.dispatch, true);
    assert.equal((await prepare()).dispatch, false);
    await failure(() => prepare("admin"), "40001");
    await failure(() => db.query("select public.clinic_staff_invite_finish($1,$2,null)", [clinic, invitation.id]), "40001");
    await db.exec("reset role");
    await db.query("insert into auth.users(id,email,invited_at,raw_user_meta_data) values($1,'new@example.invalid',now(),'{\"full_name\":\"Invited User\"}')", [newUser]);
    await db.exec("set local role authenticated");
    await db.query("select public.clinic_staff_invite_finish($1,$2,$3)", [clinic, invitation.id, newUser]);
    await db.query("select public.clinic_staff_invite_finish($1,$2,null)", [clinic, invitation.id]);
    assert.equal((await db.query("select count(*)::int as count from public.clinic_members where user_id=$1", [newUser])).rows[0].count, 1);
    await failure(() => db.query("select public.clinic_staff_role($1,$2,'doctor')", [clinic, admin]));
    await actor(receptionist);
    await failure(() => db.query("select public.clinic_staff_invite_prepare($1,'blocked@example.invalid','admin',$2)", [clinic, randomUUID()]));
  });
  test("self-registered accounts require confirmed email and clinic-scoped administrator approval", async () => {
    const newUser = randomUUID();
    await db.exec("reset role");
    await db.query(
      "insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at) values($1,'pending@example.invalid','{\"full_name\":\"Pending User\"}',now())",
      [newUser],
    );
    await db.exec("set local role authenticated");

    await actor(newUser);
    await db.query("select public.clinic_signup_request($1)", [clinic]);
    await db.query("select public.clinic_signup_request($1)", [clinic]);
    await failure(() => db.query("select * from public.clinic_signup_requests"));
    assert.equal((await db.query("select role from public.clinic_members where clinic_id=$1 and user_id=$2", [clinic, newUser])).rows.length, 0);

    await failure(() => db.query("select public.clinic_signup_list($1)", [clinic]));
    await actor(doctorUser);
    await failure(() => db.query("select public.clinic_signup_list($1)", [clinic]));
    assert.deepEqual((await db.query("select public.clinic_signup_list($1) as value", [otherClinic])).rows[0].value, []);
    await failure(() => db.query("select public.clinic_signup_assign($1,$2,'admin')", [clinic, newUser]));

    await actor(admin);
    const requests = (await db.query("select public.clinic_signup_list($1) as value", [clinic])).rows[0].value;
    assert.equal(requests.length, 1);
    assert.equal(requests[0].user_id, newUser);
    assert.equal(requests[0].email, "pending@example.invalid");
    await failure(() => db.query("select public.clinic_signup_assign($1,$2,'owner')", [clinic, newUser]), "22023");
    await db.query("select public.clinic_signup_assign($1,$2,'receptionist')", [clinic, newUser]);

    assert.equal((await db.query("select role from public.clinic_members where clinic_id=$1 and user_id=$2", [clinic, newUser])).rows[0].role, "receptionist");
    assert.equal((await db.query("select full_name from public.profiles where id=$1", [newUser])).rows[0].full_name, "Pending User");
    assert.deepEqual((await db.query("select public.clinic_signup_list($1) as value", [clinic])).rows[0].value, []);
  });
  test("unconfirmed signups cannot request clinic access", async () => {
    const newUser = randomUUID();
    await db.exec("reset role");
    await db.query("insert into auth.users(id,email) values($1,'unconfirmed@example.invalid')", [newUser]);
    await db.exec("set local role authenticated");
    await actor(newUser);
    await failure(() => db.query("select public.clinic_signup_request($1)", [clinic]));
    await db.exec("reset role");
    await db.query("update auth.users set email_confirmed_at=now() where id=$1", [doctorUser]);
    await db.exec("set local role authenticated");
    await actor(doctorUser);
    await failure(() => db.query("select public.clinic_signup_request($1)", [clinic]), "22023");
  });
  test("administrators can decline a request without deleting the account, and the user may request again", async () => {
    const newUser = randomUUID();
    await db.exec("reset role");
    await db.query(
      "insert into auth.users(id,email,email_confirmed_at) values($1,'declined@example.invalid',now())",
      [newUser],
    );
    await db.exec("set local role authenticated");
    await actor(newUser);
    await db.query("select public.clinic_signup_request($1)", [clinic]);
    await actor(admin);
    await db.query("select public.clinic_signup_decline($1,$2)", [clinic, newUser]);
    assert.deepEqual((await db.query("select public.clinic_signup_list($1) as value", [clinic])).rows[0].value, []);
    await db.exec("reset role");
    assert.equal((await db.query("select count(*)::int as count from auth.users where id=$1", [newUser])).rows[0].count, 1);
    await db.exec("set local role authenticated");
    await actor(newUser);
    await db.query("select public.clinic_signup_request($1)", [clinic]);
    await actor(admin);
    assert.equal((await db.query("select public.clinic_signup_list($1) as value", [clinic])).rows[0].value.length, 1);
  });
});

for (const roleType of ["varchar(32)", "public.clinic_staff_role_type"]) {
  test(`access upgrade preserves ${roleType} roles through permission grants and staff assignments`, async (t) => {
    const database = await createDatabase(roleType);
    t.after(() => database.close());
    await database.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    await database.exec("set role authenticated");
    const current = (await database.query("select public.clinic_access_definitions($1) as value", [clinic])).rows[0].value;
    current.roles.doctor = ["patients.view", "patients.create"];
    await database.query("select public.clinic_access_save($1,$2,$3)", [clinic, current.version, JSON.stringify(current.roles)]);
    const saved = (await database.query("select public.clinic_access_definitions($1) as value", [clinic])).rows[0].value;
    assert.deepEqual(saved.roles.doctor, current.roles.doctor);
    await database.query("select public.clinic_staff_role($1,$2,'receptionist')", [clinic, doctorUser]);
    assert.equal((await database.query("select role from public.clinic_members where clinic_id=$1 and user_id=$2", [clinic, doctorUser])).rows[0].role, "receptionist");

    const invitation = (await database.query("select public.clinic_staff_invite_prepare($1,'typed-role@example.invalid','doctor',$2) as value", [clinic, randomUUID()])).rows[0].value;
    const newUser = randomUUID();
    await database.exec("reset role");
    await database.query("insert into auth.users(id,email,invited_at) values($1,'typed-role@example.invalid',now())", [newUser]);
    await database.exec("set role authenticated");
    await database.query("select public.clinic_staff_invite_finish($1,$2,$3)", [clinic, invitation.id, newUser]);
    assert.equal((await database.query("select role from public.clinic_members where clinic_id=$1 and user_id=$2", [clinic, newUser])).rows[0].role, "doctor");
    assert.equal((await database.query("select role from public.clinic_members where clinic_id=$1 and user_id=$2", [clinic, owner])).rows[0].role, "owner");
    const column = (await database.query("select pg_catalog.format_type(atttypid,atttypmod) as type from pg_catalog.pg_attribute where attrelid='public.clinic_members'::regclass and attname='role'")).rows[0];
    assert.equal(column.type, roleType === "varchar(32)" ? "character varying(32)" : "clinic_staff_role_type");
  });
}

for (const roleType of ["text", "varchar(32)", "public.clinic_staff_role_type"]) {
  test(`custom roles enforce scoped permissions, protected system roles and invitation retries with ${roleType}`, async (t) => {
    const database = await createDatabase(roleType, true);
    t.after(() => database.close());
    await database.exec("begin");
    const acting = async (id) => database.query("select set_config('request.jwt.claim.sub',$1,true)", [id]);
    const reject = (operation, code) => failure(operation, code, database);
    await acting(owner);
    await database.exec("set local role authenticated");
    const permissions = ["patients.view", "patients.create", "appointments.view", "appointments.status"];
    const save = async (name, grants = permissions, id = null, version = null) =>
      (await database.query("select public.clinic_role_save($1,$2,$3,$4,'Clinical staff',$5) as id", [clinic, id, version, name, grants])).rows[0].id;
    const roleId = await save("Nurse");
    await database.query("select public.clinic_staff_assign_custom_role($1,$2,$3)", [clinic, doctorUser, roleId]);
    await acting(doctorUser);
    const me = (await database.query("select public.clinic_access_me($1) as value", [clinic])).rows[0].value;
    assert.equal(me.role, "custom");
    assert.equal(me.role_name, "Nurse");
    assert.deepEqual([...me.permissions].sort(), [...permissions].sort());
    await database.query("insert into public.patients(clinic_id,full_name) values($1,'Custom role patient')", [clinic]);
    await reject(() => database.query("select public.clinic_role_list($1)", [clinic]));
    await reject(() => save("Escalation", ["settings.view"]));
    await reject(() => database.query("update public.clinic_custom_roles set permissions=array['settings.view'] where id=$1", [roleId]));
    await reject(() => database.query("select public.roles_staff_role($1,$2,'admin')", [clinic, doctorUser]));
    await acting(owner);
    await save("Senior Nurse", [...permissions, "patients.edit"], roleId, 1);
    await reject(() => save("Stale", permissions, roleId, 1), "40001");
    await reject(() => save(" senior nurse "), "22023");
    await reject(() => save("Doctor"), "22023");
    await reject(() => save("Invalid action", ["patients.create"]), "22023");
    await reject(() => save("Custom administrator", ["settings.view"]), "22023");
    await reject(() => database.query("select public.clinic_staff_assign_custom_role($1,$2,$3)", [clinic, owner, roleId]));
    const foreignRole = randomUUID();
    await database.exec("reset role");
    await database.query("insert into public.clinic_custom_roles(id,clinic_id,name) values($1,$2,'Other clinic role')", [foreignRole, otherClinic]);
    await database.exec("set local role authenticated");
    await reject(() => database.query("select public.clinic_staff_assign_custom_role($1,$2,$3)", [clinic, doctorUser, foreignRole]), "P0002");
    await database.query("select public.clinic_staff_role($1,$2,'receptionist')", [clinic, doctorUser]);
    await acting(doctorUser);
    assert.equal((await database.query("select public.clinic_access_me($1) as value", [clinic])).rows[0].value.role, "receptionist");
    await acting(owner);
    const key = randomUUID();
    const prepare = async (customId = roleId) => (await database.query(
      "select public.clinic_staff_invite_custom_prepare($1,'custom-role@example.invalid',$2,$3) as value", [clinic, customId, key])).rows[0].value;
    const invitation = await prepare();
    assert.equal(invitation.dispatch, true);
    assert.equal((await prepare()).dispatch, false);
    const secondRole = await save("Lab Assistant", []);
    await reject(() => prepare(secondRole), "40001");
    await reject(() => database.query("select public.clinic_staff_invite_prepare($1,'custom-role@example.invalid','doctor',$2)", [clinic, key]), "40001");
    const newUser = randomUUID();
    await database.exec("reset role");
    await database.query("insert into auth.users(id,email,invited_at) values($1,'custom-role@example.invalid',now())", [newUser]);
    await database.exec("set local role authenticated");
    await database.query("select public.clinic_staff_invite_finish($1,$2,$3)", [clinic, invitation.id, newUser]);
    const directory = (await database.query("select public.clinic_staff_list($1) as value", [clinic])).rows[0].value;
    assert.equal(directory.staff.find((member) => member.user_id === newUser).role_name, "Senior Nurse");
    assert.equal(directory.invitations[0].custom_role_id, roleId);
    await acting(newUser);
    assert.equal((await database.query("select public.clinic_can($1,'patients.edit') as allowed", [clinic])).rows[0].allowed, true);
    assert.equal((await database.query("select public.clinic_can($1,'settings.view') as allowed", [clinic])).rows[0].allowed, false);
    await acting(owner);
    await database.query("select public.clinic_staff_role($1,$2,'receptionist')", [clinic, newUser]);
    await database.query("select public.clinic_staff_invite_finish($1,$2,null)", [clinic, invitation.id]);
    await acting(newUser);
    assert.equal((await database.query("select public.clinic_access_me($1) as value", [clinic])).rows[0].value.role, "receptionist");
    await database.exec("rollback");
  });
}

describe("doctor availability", () => {
  const secondDoctor = "30000000-0000-4000-8000-000000000002";
  const foreignDoctor = "30000000-0000-4000-8000-000000000003";
  const list = async () => (await db.query("select public.clinic_doctor_availability_list($1) as value", [clinic])).rows[0].value;
  const link = (id = doctor, userId = doctorUser, expectedUser = null) =>
    db.query("select public.clinic_doctor_account_link($1,$2,$3,$4)", [clinic, id, userId, expectedUser]);
  const record = async (available = true, version = 0, id = doctor) =>
    (await db.query("select public.clinic_doctor_availability_save($1,$2,$3,$4) as value", [clinic, id, available, version])).rows[0].value;
  const statuses = async (id = null) =>
    (await db.query("select * from public.clinic_doctor_availability_status($1,$2)", [clinic, id])).rows;

  before(async () => {
    db = await createDatabase("text", true);
    await db.query("insert into public.doctors values($1,$2,'Second Doctor','General'),($3,$4,'Foreign Doctor','General')",
      [secondDoctor, clinic, foreignDoctor, otherClinic]);
    await db.exec(await readFile(new URL("../supabase/existing_clinic_doctor_availability.sql", import.meta.url), "utf8"));
  });
  after(async () => db?.close());
  beforeEach(async () => { await db.exec("begin"); await actor(admin); await db.exec("set local role authenticated"); });
  afterEach(async () => db.exec("rollback"));

  test("administrator links clinic doctor accounts, while doctors see and update only themselves", async () => {
    assert.equal((await list()).doctors.length, 2);
    assert.equal((await statuses(doctor))[0].available, false);
    await actor(doctorUser);
    assert.equal((await list()).doctors.length, 0);
    await failure(() => record());
    await failure(() => link());
    await actor(admin);
    await link();
    await actor(doctorUser);
    const directory = await list();
    assert.deepEqual(directory.doctors.map((entry) => entry.doctor_id), [doctor]);
    assert.deepEqual(directory.accounts, []);
    const saved = await record();
    assert.equal(saved.available, true);
    assert.equal(saved.version, 1);
    assert.ok(saved.recorded_at);
    await failure(() => record(true, 0, secondDoctor));
    assert.equal((await statuses(doctor))[0].available, true);
    const records = (await list()).records;
    assert.equal(records.length, 1);
    assert.equal(records[0].recorded_by, doctorUser);
    assert.equal(records[0].recorded_at, saved.recorded_at);
    await record(false, 1);
    assert.equal((await list()).records.length, 2);
    assert.equal((await statuses(doctor))[0].available, false);
  });

  test("receptionists can read presence for booking, but cannot open management or write records", async () => {
    await record();
    await actor(receptionist);
    assert.equal((await statuses(doctor))[0].available, true);
    await failure(() => list());
    await failure(() => record(false, 1));
    await failure(() => link());
    await actor(admin);
    await changeRolePermissions("receptionist", []);
    await actor(receptionist);
    await failure(() => statuses());
  });

  test("cross-clinic records, non-doctor links, custom roles and anonymous access are rejected", async () => {
    await failure(() => link(foreignDoctor), "P0002");
    await failure(() => statuses(foreignDoctor), "P0002");
    await failure(() => record(true, 0, foreignDoctor), "P0002");
    await failure(() => link(doctor, receptionist), "22023");
    await link();
    await failure(() => link(secondDoctor), "22023");
    await actor(receptionist);
    await failure(() => db.query("select * from public.clinic_doctor_availability_status($1,null)", [otherClinic]));
    await actor(admin);
    const customRole = (await db.query("select public.clinic_role_save($1,null,null,'Assistant','',array['doctors.view']) as id", [clinic])).rows[0].id;
    await db.query("select public.clinic_staff_assign_custom_role($1,$2,$3)", [clinic, doctorUser, customRole]);
    await actor(doctorUser);
    await failure(() => list());
    await failure(() => record());
    assert.equal((await statuses()).length, 2);
    await db.exec("set local role anon");
    await failure(() => statuses());
    await failure(() => list());
  });

  test("stale and repeated toggles never overwrite status or add duplicate arrival records", async () => {
    await failure(() => record(false), "22023");
    await record();
    await failure(() => record(false, 0), "40001");
    await failure(() => record(true, 1), "22023");
    assert.equal((await list()).records.length, 1);
    assert.equal((await statuses(doctor))[0].version, 1);
    await record(false, 1);
    assert.deepEqual((await list()).records.map((entry) => entry.available), [false, true]);
    assert.equal((await statuses(doctor))[0].version, 2);
  });

  test("account changes require the current link and a recorded departure, and direct writes are forbidden", async () => {
    await link();
    await failure(() => link(doctor, null), "40001");
    await record();
    await failure(() => link(doctor, null, doctorUser), "22023");
    for (const table of ["doctor_accounts", "doctor_availability", "doctor_availability_records"]) {
      await failure(() => db.query(`select * from public.${table}`));
      await failure(() => db.query(`delete from public.${table}`));
    }
    await failure(() => db.query("update public.doctor_availability set available=false"));
    await record(false, 1);
    await link(doctor, null, doctorUser);
    await actor(doctorUser);
    await failure(() => record(true, 2));
    assert.equal((await list()).records.length, 0);
    await actor(admin);
    assert.equal((await list()).records.length, 2);
  });

  test("current presence is informational and does not block a future appointment", async () => {
    await db.query("select public.clinic_appointment_status($1,$2,1,'cancelled')", [clinic, appointment]);
    const id = (await db.query(
      "select public.clinic_appointment_save($1,null,null,$2,$3,'2099-01-05T09:00Z',30,'scheduled','') as id",
      [clinic, patient, doctor],
    )).rows[0].id;
    assert.ok(id);
    assert.equal((await statuses(doctor))[0].available, false);
    await record();
    assert.equal((await db.query("select id from public.clinic_appointment_list($1,'2099-01-05T00:00Z','2099-01-06T00:00Z')", [clinic])).rows[0].id, id);
  });
});

describe("doctor schedules", () => {
  const secondDoctor = "30000000-0000-4000-8000-000000000002";
  const foreignDoctor = "30000000-0000-4000-8000-000000000003";
  const weekday = new Date("2099-01-05T00:00:00Z").getUTCDay();
  const hours = [{ weekday, start_time: "09:00", end_time: "10:00" }];
  const get = async (id = doctor) => (await db.query("select public.clinic_doctor_schedule_get($1,$2) as value", [clinic, id])).rows[0].value;
  const save = async (weekly = hours, version = 0, id = doctor) =>
    (await db.query("select public.clinic_doctor_schedule_save($1,$2,$3,$4) as value", [clinic, id, version, JSON.stringify(weekly)])).rows[0].value;
  const booking = async ({ start = "2099-01-05T03:30:00Z", duration = 30, id = null, version = null, status = "scheduled", doctorId = doctor } = {}) =>
    (await db.query("select public.clinic_appointment_save($1,$2,$3,$4,$5,$6,$7,$8,'Test schedule') as id",
      [clinic, id, version, patient, doctorId, start, duration, status])).rows[0].id;
  before(async () => {
    db = await createDatabase("text", true);
    await db.query("insert into public.doctors values($1,$2,'Second Doctor','General'),($3,$4,'Foreign Doctor','General')",
      [secondDoctor, clinic, foreignDoctor, otherClinic]);
    await db.exec("update public.appointments set status='cancelled'");
    for (const name of ["doctor_availability", "doctor_schedules"]) {
      await db.exec(await readFile(new URL(`../supabase/existing_clinic_${name}.sql`, import.meta.url), "utf8"));
    }
  });
  after(async () => db?.close());
  beforeEach(async () => { await db.exec("begin"); await actor(admin); await db.exec("set local role authenticated"); });
  afterEach(async () => db.exec("rollback"));

  test("administrators edit all schedules, while linked doctors edit only their own and other staff are read-only", async () => {
    assert.equal((await get()).version, 0);
    await save();
    await db.query("select public.clinic_doctor_account_link($1,$2,$3,null)", [clinic, doctor, doctorUser]);
    await actor(doctorUser);
    assert.equal((await get()).can_edit, true);
    assert.equal((await get(secondDoctor)).can_edit, false);
    await save([{ weekday, start_time: "10:00", end_time: "11:00" }], 1);
    await failure(() => save(hours, 0, secondDoctor));
    await actor(receptionist);
    assert.equal((await get()).can_edit, false);
    await failure(() => save(hours, 2));
    await actor(admin);
    const customRole = (await db.query("select public.clinic_role_save($1,null,null,'Schedule reader','',array['doctors.view']) as id", [clinic])).rows[0].id;
    await db.query("select public.clinic_staff_assign_custom_role($1,$2,$3)", [clinic, doctorUser, customRole]);
    await actor(doctorUser);
    assert.equal((await get()).can_edit, false);
    await failure(() => save(hours, 2));
  });

  test("invalid weekdays, duplicate days, reversed hours and stale versions do not replace the saved schedule", async () => {
    const first = await save();
    assert.deepEqual(first.weekly, hours);
    assert.equal(first.timezone, "Asia/Colombo");
    for (const weekly of [[...hours, ...hours], [{ weekday: 7, start_time: "09:00", end_time: "10:00" }],
      [{ weekday, start_time: "10:00", end_time: "09:00" }], [{ weekday, start_time: "09:00", end_time: "09:00" }],
      [{ weekday, start_time: "25:00", end_time: "26:00" }], [{ weekday, start_time: null, end_time: "10:00" }]]) {
      await failure(() => save(weekly, 1), "22023");
    }
    await failure(() => save([], 0), "40001");
    assert.deepEqual((await get()).weekly, hours);
    assert.equal((await save([], 1)).version, 2);
    await failure(() => booking(), "22023");
  });

  test("bookings use the clinic weekday and require the full duration, including exact boundaries", async () => {
    await failure(() => booking(), "22023");
    await save();
    await failure(() => booking({ start: "2099-01-05T03:00:00Z" }), "22023");
    await failure(() => booking({ start: "2099-01-05T04:00:01Z" }), "22023");
    await failure(() => booking({ start: "2099-01-05T04:30:00Z" }), "22023");
    await failure(() => booking({ start: "2099-01-06T03:30:00Z" }), "22023");
    const first = await booking();
    const second = await booking({ start: "2099-01-05T04:00:00Z" });
    assert.ok(first && second);
    assert.notEqual(first, second);
    await failure(() => booking(), "23P01");
  });

  test("UTC date differences and midnight-spanning visits are checked in Asia/Colombo", async () => {
    await save([{ weekday, start_time: "00:15", end_time: "01:00" }]);
    const id = await booking({ start: "2099-01-04T18:45:00Z" });
    assert.ok(id);
    await failure(() => booking({ start: "2099-01-04T18:30:00Z", duration: 5 }), "22023");
    await save([{ weekday: (weekday + 6) % 7, start_time: "23:00", end_time: "23:59" }], 1);
    await failure(() => booking({ start: "2099-01-04T18:00:00Z", duration: 30 }), "22023");
  });

  test("schedule changes preserve existing bookings and cancellation, but rescheduling and changing doctors are checked", async () => {
    await save();
    const id = await booking();
    await save([], 1);
    await booking({ id, version: 1 });
    await failure(() => booking({ id, version: 2, start: "2099-01-05T04:00:00Z" }), "22023");
    await failure(() => booking({ id, version: 2, duration: 45 }), "22023");
    await failure(() => booking({ id, version: 2, doctorId: secondDoctor }), "22023");
    await booking({ id, version: 2, status: "cancelled" });
    assert.equal((await db.query("select status from public.clinic_appointment_list($1,'2099-01-05T00:00Z','2099-01-06T00:00Z')", [clinic])).rows[0].status, "cancelled");
  });

  test("cross-clinic access, revoked read permissions and direct schedule writes are rejected", async () => {
    await failure(() => get(foreignDoctor), "P0002");
    await failure(() => save(hours, 0, foreignDoctor), "P0002");
    for (const table of ["doctor_schedules", "doctor_schedule_hours"]) {
      await failure(() => db.query(`select * from public.${table}`));
      await failure(() => db.query(`delete from public.${table}`));
    }
    await changeRolePermissions("receptionist", []);
    await actor(receptionist);
    await failure(() => get());
    await actor(admin);
    await failure(() => db.query("select public.clinic_doctor_schedule_get($1,$2)", [otherClinic, foreignDoctor]));
    await db.exec("set local role anon");
    await failure(() => get());
    await failure(() => save());
  });
});
