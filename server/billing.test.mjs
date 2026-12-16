import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { buildApp } from "./app.mjs";

const clinic = "10000000-0000-4000-8000-000000000001";
const patient = "20000000-0000-4000-8000-000000000001";
const service = "30000000-0000-4000-8000-000000000001";
const base = `/api/clinics/${clinic}/billing`;
const headers = { authorization: "Bearer test-token" };
function setup(t, result = { data: randomUUID(), error: null }) {
  const calls = [];
  const app = buildApp({ url: "https://example.invalid", key: "test-key", logger: false, clientFactory: () => ({
    auth: { getUser: async () => ({ data: { user: { id: patient } }, error: null }) },
    rpc: (name, args) => { calls.push({ name, args }); return Promise.resolve(result); },
  }) });
  t.after(() => app.close());
  return { app, calls };
}
test("billing routes require authentication", async (t) => {
  const { app, calls } = setup(t);
  assert.equal((await app.inject({ url: `${base}/options?kind=patients` })).statusCode, 401);
  assert.equal(calls.length, 0);
});
test("billing validates item quantities and exact price shapes before database access", async (t) => {
  const { app, calls } = setup(t);
  for (const items of [[], [{ service_id: service, quantity: 0, expected_unit_price: "1" }], [{ service_id: service, quantity: 1, expected_unit_price: "1.001" }]]) {
    assert.equal((await app.inject({ method: "POST", url: `${base}/invoices`, headers, payload: { request_key: randomUUID(), patient_id: patient, items } })).statusCode, 400);
  }
  assert.equal(calls.length, 0);
});
test("payment amounts and methods are checked before ledger writes", async (t) => {
  const { app, calls } = setup(t);
  for (const payload of [{ amount: "-1", method: "cash" }, { amount: "1.001", method: "cash" }, { amount: "1.00", method: "crypto" }]) {
    assert.equal((await app.inject({ method: "POST", url: `${base}/invoices/${patient}/payments`, headers, payload: { ...payload, request_key: randomUUID() } })).statusCode, 400);
  }
  assert.equal(calls.length, 0);
});
test("missing billing functions identify the billing setup, not appointment setup", async (t) => {
  const { app } = setup(t, { data: null, error: { code: "PGRST202" } });
  const response = await app.inject({ url: `${base}/options?kind=patients`, headers });
  assert.equal(response.statusCode, 503);
  assert.match(response.json().message, /billing SQL script/);
});
