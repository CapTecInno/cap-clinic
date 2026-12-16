import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { buildApp } from "./app.mjs";
const clinic = "10000000-0000-4000-8000-000000000001";
const id = "20000000-0000-4000-8000-000000000001";
const path = `/api/clinics/${clinic}/staff/invitations`;
const signupRequestsPath = `/api/clinics/${clinic}/staff/signup-requests`;
const payload = { email: "staff@example.invalid", role: "doctor", request_key: randomUUID() };
const headers = { authorization: "Bearer test-token" };
function setup(t, options = {}) {
  const calls = []; let emails = 0;
  const app = buildApp({
    url: "https://example.invalid", key: "public-test", logger: false,
    invitationKey: options.unconfigured ? undefined : "test-server-only-key",
    invitationRedirect: "https://clinic.example.invalid/set-password",
    clientFactory: () => ({
      auth: { getUser: async () => ({ data: { user: { id, user_metadata: { role: "owner" } } }, error: null }) },
      rpc: async (name, args) => {
        calls.push({ name, args });
        if (name === "clinic_access_me") return { error: options.accessError || null, data: options.accessData || null };
        if (name === options.missingFunction) return { error: { code: "PGRST202", message: "Function not found." } };
        if (options.denied) return { error: { code: "42501", message: "Administrators only." } };
        if (name === "clinic_signup_list") return { error: null, data: options.requests || [] };
        return { error: null, data: ["clinic_staff_invite_prepare", "clinic_staff_invite_custom_prepare"].includes(name)
          ? { id, email: payload.email, state: "sending", dispatch: !options.retry } : id };
      },
      from(table) {
        const query = { table, filters: [] };
        calls.push(query);
        return {
          select() { return this; },
          eq(column, value) { query.filters.push([column, value]); return this; },
          async maybeSingle() {
            const row = { clinic_id: options.membershipClinic || clinic, user_id: id, role: options.membershipRole };
            const matches = row.role && query.filters.every(([column, value]) => row[column] === value);
            return { data: matches ? row : null, error: options.membershipError || null };
          },
        };
      },
    }),
    invitationClientFactory: () => ({ auth: { admin: { inviteUserByEmail: async () => {
      emails++;
      return options.deliveryError ? { error: { code: "delivery_failed", status: 503 }, data: {} } : { data: { user: { id } }, error: null };
    } } } }),
  });
  t.after(() => app.close());
  return { app, calls, emailCount: () => emails };
}
test("existing owners and admins retain authenticated clinic access before the permissions upgrade", async (t) => {
  for (const membershipRole of ["owner", "admin"]) {
    const { app, calls } = setup(t, { membershipRole, accessError: { code: "PGRST202" } });
    const result = await app.inject({ url: `/api/clinics/${clinic}/access`, headers });
    assert.equal(result.statusCode, 200);
    assert.equal(result.json().role, "administrator");
    assert.equal(result.json().setupRequired, true);
    assert.ok(result.json().permissions.includes("settings.view"));
    assert.ok(result.json().permissions.includes("patients.create"));
    assert.deepEqual(calls[1], { table: "clinic_members", filters: [["clinic_id", clinic], ["user_id", id]] });
  }
});
test("missing permission functions never elevate metadata roles, non-admins or a different clinic's owner", async (t) => {
  for (const options of [{ membershipRole: "doctor" }, { membershipRole: "receptionist" }, {},
    { membershipRole: "owner", membershipClinic: "30000000-0000-4000-8000-000000000001" }]) {
    const { app } = setup(t, { ...options, accessError: { code: "PGRST202" } });
    const result = await app.inject({ url: `/api/clinics/${clinic}/access`, headers });
    assert.equal(result.statusCode, 503);
    assert.equal(result.json().permissions, undefined);
  }
});
test("configured permission denial and database outages do not activate legacy administrator access", async (t) => {
  for (const [code, status] of [["42501", 403], ["08006", 502]]) {
    const { app, calls } = setup(t, { membershipRole: "owner", accessError: { code, message: "Access unavailable." } });
    assert.equal((await app.inject({ url: `/api/clinics/${clinic}/access`, headers })).statusCode, status);
    assert.equal(calls.length, 1);
    const failed = setup(t, { membershipRole: "owner", accessError: { code: "PGRST202" }, membershipError: { code, message: "Membership unavailable." } });
    assert.equal((await failed.app.inject({ url: `/api/clinics/${clinic}/access`, headers })).statusCode, status);
  }
});
test("installed permission definitions remain authoritative and access discovery requires sign-in", async (t) => {
  const accessData = { role: "doctor", permissions: ["patients.view"] };
  const { app, calls } = setup(t, { accessData, membershipRole: "owner" });
  assert.equal((await app.inject({ url: `/api/clinics/${clinic}/access` })).statusCode, 401);
  assert.equal(calls.length, 0);
  const result = await app.inject({ url: `/api/clinics/${clinic}/access`, headers });
  assert.deepEqual(result.json(), accessData);
  assert.equal(calls.length, 1);
});
test("staff invitations deny unverified and non-admin callers before privileged email access", async (t) => {
  const { app, emailCount } = setup(t, { denied: true });
  assert.equal((await app.inject({ method: "POST", url: path, payload })).statusCode, 401);
  assert.equal((await app.inject({ method: "POST", url: path, headers, payload })).statusCode, 403);
  assert.equal(emailCount(), 0);
});
test("staff invitations require server-only configuration and do not reserve failed setup requests", async (t) => {
  const { app, calls, emailCount } = setup(t, { unconfigured: true });
  const result = await app.inject({ method: "POST", url: path, headers, payload });
  assert.equal(result.statusCode, 503);
  assert.match(result.json().message, /server-only/);
  assert.equal(emailCount(), 0);
  assert.equal(calls.length, 1);
});
test("staff invitations finalize the verified account, while retries only reconcile delivery", async (t) => {
  for (const retry of [false, true]) {
    const { app, calls, emailCount } = setup(t, { retry });
    const result = await app.inject({ method: "POST", url: path, headers, payload });
    assert.equal(result.statusCode, retry ? 200 : 201);
    assert.equal(emailCount(), retry ? 0 : 1);
    assert.equal(calls.at(-1).name, "clinic_staff_invite_finish");
    assert.equal(calls.at(-1).args.p_user_id, retry ? null : id);
    assert.ok(!result.body.includes("test-server-only-key"));
  }
});
test("uncertain email delivery is an explicit failure, not success or a second email", async (t) => {
  const { app, calls, emailCount } = setup(t, { deliveryError: true });
  assert.equal((await app.inject({ method: "POST", url: path, headers, payload })).statusCode, 502);
  assert.equal(emailCount(), 1);
  assert.ok(!calls.some((call) => call.name === "clinic_staff_invite_finish" || call.name === "clinic_staff_invite_close"));
});
test("custom staff role assignments and invitations forward role IDs without granting an administrator base role", async (t) => {
  const { app, calls, emailCount } = setup(t);
  const rolePayload = { user_id: id, role: "doctor", custom_role_id: clinic };
  assert.equal((await app.inject({ method: "POST", url: `/api/clinics/${clinic}/staff/role`, headers, payload: rolePayload })).statusCode, 200);
  assert.equal(calls[0].name, "clinic_staff_assign_custom_role");
  assert.deepEqual(calls[0].args, { p_clinic_id: clinic, p_user_id: id, p_role_id: clinic });
  const result = await app.inject({ method: "POST", url: path, headers, payload: { ...payload, custom_role_id: clinic } });
  assert.equal(result.statusCode, 201);
  assert.equal(calls.find((call) => call.name === "clinic_staff_invite_custom_prepare").args.p_role_id, clinic);
  assert.equal(emailCount(), 1);
  assert.equal((await app.inject({ method: "POST", url: path, headers, payload: { ...payload, role: "admin", custom_role_id: clinic } })).statusCode, 400);
});
test("pending signup requests are authenticated, clinic-scoped, and restricted to administrators", async (t) => {
  const requests = [{ user_id: id, email: payload.email, full_name: "New Staff", requested_at: "2026-01-01T00:00:00Z" }];
  const { app, calls } = setup(t, { requests });
  assert.equal((await app.inject({ url: signupRequestsPath })).statusCode, 401);
  const result = await app.inject({ url: signupRequestsPath, headers });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.json(), { requests });
  assert.deepEqual(calls[0], { name: "clinic_signup_list", args: { p_clinic_id: clinic } });
  const denied = setup(t, { denied: true });
  assert.equal((await denied.app.inject({ url: signupRequestsPath, headers })).statusCode, 403);
});
test("pending signup assignment validates roles and forwards only the confirmed request identity", async (t) => {
  const { app, calls } = setup(t);
  const assignPath = `${signupRequestsPath}/assign`;
  const body = { user_id: id, role: "receptionist" };
  assert.equal((await app.inject({ method: "POST", url: assignPath, headers, payload: body })).statusCode, 200);
  assert.deepEqual(calls[0], { name: "clinic_signup_assign", args: { p_clinic_id: clinic, p_user_id: id, p_role: "receptionist" } });
  assert.equal((await app.inject({ method: "POST", url: assignPath, headers, payload: { ...body, role: "owner" } })).statusCode, 400);
  assert.equal((await app.inject({ method: "POST", url: `${signupRequestsPath}/decline`, headers, payload: { user_id: id } })).statusCode, 200);
  assert.equal(calls[1].name, "clinic_signup_decline");
  assert.deepEqual(calls[1].args, { p_clinic_id: clinic, p_user_id: id });
  assert.equal((await app.inject({ method: "POST", url: assignPath, payload: body })).statusCode, 401);
});
test("missing signup approval upgrade reports the required SQL script", async (t) => {
  const { app } = setup(t, { missingFunction: "clinic_signup_list" });
  const result = await app.inject({ url: signupRequestsPath, headers });
  assert.equal(result.statusCode, 503);
  assert.match(result.json().message, /existing_clinic_self_registration\.sql/);
});
