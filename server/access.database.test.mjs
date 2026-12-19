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
