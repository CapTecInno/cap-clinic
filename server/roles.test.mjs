import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "./app.mjs";

const clinic = "10000000-0000-4000-8000-000000000001";
const roleId = "20000000-0000-4000-8000-000000000001";
const url = `/api/clinics/${clinic}/roles`;
const headers = { authorization: "Bearer role-test" };
const payload = { name: "Nurse", description: "Clinical support", permissions: ["patients.view"] };
function setup(t, error) {
  const calls = [];
  const app = buildApp({ url: "https://example.invalid", key: "test-key", logger: false, clientFactory: () => ({
    auth: { getUser: async () => ({ data: { user: { id: roleId } }, error: null }) },
    rpc: async (name, args) => { calls.push({ name, args }); return { error, data: name === "clinic_role_list" ? { roles: [] } : roleId }; },
  }) });
  t.after(() => app.close());
  return { app, calls };
}
test("role management requires sign-in and database-confirmed administration", async (t) => {
  const { app, calls } = setup(t, { code: "42501", message: "Administrators only." });
  assert.equal((await app.inject({ url })).statusCode, 401);
  assert.equal(calls.length, 0);
  assert.equal((await app.inject({ url, headers })).statusCode, 403);
  assert.equal((await app.inject({ method: "POST", url, headers, payload })).statusCode, 403);
});
test("role creation and editing forward the clinic, permissions and optimistic version", async (t) => {
  const { app, calls } = setup(t);
  assert.equal((await app.inject({ method: "POST", url, headers, payload })).statusCode, 201);
  assert.deepEqual(calls[0], { name: "clinic_role_save", args: { p_clinic_id: clinic, p_id: null, p_version: null,
    p_name: payload.name, p_description: payload.description, p_permissions: payload.permissions } });
  assert.equal((await app.inject({ method: "POST", url: `${url}/${roleId}`, headers, payload: { ...payload, version: 3 } })).statusCode, 200);
  assert.equal(calls[1].args.p_id, roleId);
  assert.equal(calls[1].args.p_version, 3);
});
test("invalid role payloads are rejected before writes and missing setup identifies the new upgrade", async (t) => {
  const { app, calls } = setup(t, { code: "PGRST202" });
  for (const body of [{ ...payload, name: "" }, { ...payload, permissions: ["patients.view", "patients.view"] }]) {
    assert.equal((await app.inject({ method: "POST", url, headers, payload: body })).statusCode, 400);
  }
  assert.equal((await app.inject({ method: "POST", url: `${url}/${roleId}`, headers, payload })).statusCode, 400);
  assert.equal(calls.length, 0);
  const response = await app.inject({ url, headers });
  assert.equal(response.statusCode, 503);
  assert.match(response.json().message, /existing_clinic_roles\.sql/);
});
