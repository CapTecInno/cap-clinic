import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "./app.mjs";

const clinicId = "10000000-0000-4000-8000-000000000001";
const patientId = "20000000-0000-4000-8000-000000000001";
const doctorId = "30000000-0000-4000-8000-000000000001";
const appointmentId = "40000000-0000-4000-8000-000000000001";
const path = `/api/clinics/${clinicId}/appointments`;
const headers = { authorization: "Bearer test-token" };
const booking = { patient_id: patientId, doctor_id: doctorId, appointment_date: "2099-01-05T09:00:00Z", duration_minutes: 30, status: "scheduled" };

function setup(t, rpc, authError = null) {
  const calls = [];
  const app = buildApp({
    url: "https://example.invalid", key: "test-key", logger: false,
    clientFactory: (_url, _key, options) => {
      assert.equal(options.global.headers.Authorization, headers.authorization);
      return {
        auth: { getUser: async (token) => {
          assert.equal(token, "test-token");
          return { data: { user: authError ? null : { id: patientId } }, error: authError };
        } },
        rpc: (name, args) => { calls.push({ name, args }); return rpc(name, args); },
      };
    },
  });
  t.after(() => app.close());
  return { app, calls };
}

test("requires a verified user before calling the appointment database", async (t) => {
  const { app, calls } = setup(t, () => { throw new Error("Must not call database"); });
  assert.equal((await app.inject({ method: "POST", url: path, payload: booking })).statusCode, 401);
  assert.equal(calls.length, 0);
  const expired = setup(t, () => { throw new Error("Must not call database"); }, { message: "expired" });
  assert.equal((await expired.app.inject({ method: "POST", url: path, headers, payload: booking })).statusCode, 401);
});

test("reports an authentication outage without incorrectly expiring the user session", async (t) => {
  const { app, calls } = setup(t, () => { throw new Error("Must not call database"); }, { status: 0 });
  const response = await app.inject({ method: "POST", url: path, headers, payload: booking });
  assert.equal(response.statusCode, 503);
  assert.ok(!response.body.includes("expired"));
  assert.equal(calls.length, 0);
});

test("the Node server listens and answers health requests over HTTP", async (t) => {
  const { app } = setup(t, () => { throw new Error("Must not call database"); });
  const address = await app.listen({ port: 0, host: "127.0.0.1" });
  const response = await fetch(`${address}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("rejects invalid duration, date, and unversioned edits without calling the database", async (t) => {
  const { app, calls } = setup(t, () => { throw new Error("Must not call database"); });
  for (const payload of [
    { ...booking, duration_minutes: 0 }, { ...booking, duration_minutes: 481 },
    { ...booking, appointment_date: "not-a-date" }, { ...booking, id: appointmentId },
    { ...booking, schedule_version: 1 },
  ]) {
    assert.equal((await app.inject({ method: "POST", url: path, headers, payload })).statusCode, 400);
  }
  assert.equal(calls.length, 0);
});

test("forwards the clinic, user-scoped fields and version to the write RPC", async (t) => {
  const { app, calls } = setup(t, async () => ({ data: appointmentId, error: null }));
  const response = await app.inject({ method: "POST", url: path, headers, payload: { ...booking, id: appointmentId, schedule_version: 3 } });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { id: appointmentId });
  assert.deepEqual(calls, [{ name: "clinic_appointment_save", args: {
    p_clinic_id: clinicId, p_id: appointmentId, p_version: 3, p_patient_id: patientId,
    p_doctor_id: doctorId, p_start: booking.appointment_date, p_duration: 30, p_status: "scheduled", p_reason: "",
  } }]);
});

test("returns actionable conflicts and hides unexpected database internals", async (t) => {
  for (const [code, expected] of [["23P01", 409], ["40001", 409], ["42501", 403], ["PGRST202", 503], ["XX000", 502]]) {
    const { app } = setup(t, async () => ({ data: null, error: { code, message: "internal-detail" } }));
    const response = await app.inject({ method: "POST", url: path, headers, payload: booking });
    assert.equal(response.statusCode, expected);
    if (expected >= 500) assert.ok(!response.body.includes("internal-detail"));
  }
});

test("loads all appointment pages and enforces a bounded date range", async (t) => {
  const offsets = [];
  const { app } = setup(t, () => ({
    range: async (from) => {
      offsets.push(from);
      return { data: from === 0 ? Array.from({ length: 1000 }, (_, id) => ({ id })) : [{ id: 1000 }], error: null };
    },
  }));
  const response = await app.inject({ url: `${path}?from=2099-01-05T00:00:00Z&to=2099-01-06T00:00:00Z`, headers });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().appointments.length, 1001);
  assert.deepEqual(offsets, [0, 1000]);
  assert.equal((await app.inject({ url: `${path}?from=2099-01-05T00:00:00Z&to=2099-03-06T00:00:00Z`, headers })).statusCode, 400);
});

test("updates status without requiring or fabricating an unknown legacy duration", async (t) => {
  const { app, calls } = setup(t, async () => ({ data: appointmentId, error: null }));
  const response = await app.inject({ method: "POST", url: `${path}/${appointmentId}/status`, headers, payload: { schedule_version: 1, status: "cancelled" } });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(calls[0], { name: "clinic_appointment_status", args: {
    p_clinic_id: clinicId, p_id: appointmentId, p_version: 1, p_status: "cancelled",
  } });
});
