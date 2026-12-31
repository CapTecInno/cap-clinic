import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "./app.mjs";

const clinic = "10000000-0000-4000-8000-000000000001";
const doctor = "30000000-0000-4000-8000-000000000001";
const user = "90000000-0000-4000-8000-000000000001";
const headers = { authorization: "Bearer test-token" };
const base = `/api/clinics/${clinic}/doctor-availability`;
const status = { doctor_id: doctor, available: true, recorded_at: "2026-12-31T06:00:00Z", version: 1 };
const schedule = { doctor_id: doctor, doctor_name: "Test Doctor", timezone: "Asia/Colombo", can_edit: true, version: 1,
  weekly: [{ weekday: 1, start_time: "09:00", end_time: "17:00" }] };
function setup(t, error = null) {
  const calls = [];
  const app = buildApp({
    url: "https://example.invalid", key: "public-test", logger: false,
    clientFactory: () => ({
      auth: { getUser: async () => ({ data: { user: { id: user } }, error: null }) },
      rpc(name, args) {
        calls.push({ name, args });
        const result = { data: name.startsWith("clinic_doctor_schedule_") ? schedule : name.endsWith("_status") ? [status] : name.endsWith("_list")
          ? { doctors: [], accounts: [], records: [] } : status, error };
        return Object.assign(Promise.resolve(result), { range: async () => result });
      },
    }),
  });
  test("doctor schedules API authenticates reads and forwards versioned weekly hours to the database", async (t) => {
    const { app, calls } = setup(t);
    const url = `/api/clinics/${clinic}/doctors/${doctor}/schedule`;
    assert.equal((await app.inject({ url })).statusCode, 401);
    assert.equal((await app.inject({ method: "POST", url, payload: { version: 0, weekly: schedule.weekly } })).statusCode, 401);
    assert.equal(calls.length, 0);
    const read = await app.inject({ url, headers });
    assert.deepEqual(read.json(), schedule);
    assert.equal(read.headers["cache-control"], "no-store");
    assert.deepEqual(calls[0], { name: "clinic_doctor_schedule_get", args: { p_clinic_id: clinic, p_doctor_id: doctor } });
    const save = await app.inject({ method: "POST", url, headers, payload: { version: 1, weekly: schedule.weekly } });
    assert.deepEqual(save.json(), schedule);
    assert.deepEqual(calls[1], { name: "clinic_doctor_schedule_save",
      args: { p_clinic_id: clinic, p_doctor_id: doctor, p_version: 1, p_weekly: schedule.weekly } });
  });
  test("doctor schedules API rejects malformed hours and exposes permission, stale edit and setup failures", async (t) => {
    const url = `/api/clinics/${clinic}/doctors/${doctor}/schedule`;
    const { app, calls } = setup(t);
    for (const payload of [{ version: null, weekly: [] }, { version: -1, weekly: [] },
      { version: 0, weekly: [{ weekday: 7, start_time: "09:00", end_time: "17:00" }] },
      { version: 0, weekly: [{ weekday: 1, start_time: "25:00", end_time: "17:00" }] },
      { version: 0, weekly: [null] }, { version: 0, weekly: [{ weekday: "1", start_time: "09:00", end_time: "17:00" }] }]) {
      assert.equal((await app.inject({ method: "POST", url, headers, payload })).statusCode, 400);
    }
    assert.equal(calls.length, 0);
    for (const [code, expected] of [["42501", 403], ["40001", 409], ["PGRST202", 503]]) {
      const failed = setup(t, { code, message: "Schedule request failed." });
      const result = await failed.app.inject({ method: "POST", url, headers, payload: { version: 0, weekly: [] } });
      assert.equal(result.statusCode, expected);
      if (code === "PGRST202") assert.match(result.json().message, /existing_clinic_doctor_schedules.sql/);
    }
  });
  t.after(() => app.close());
  return { app, calls };
}
test("doctor availability API requires authentication for all reads and writes", async (t) => {
  const { app, calls } = setup(t);
  for (const url of [base, `${base}/status`, `${base}/${doctor}`, `${base}/${doctor}/account`]) {
    const write = url.includes(doctor);
    const result = await app.inject({ url, ...(write ? { method: "POST", payload: url.endsWith("/account")
      ? { user_id: user, expected_user_id: null } : { available: true, version: 0 } } : {}) });
    assert.equal(result.statusCode, 401);
  }
  assert.equal(calls.length, 0);
});
test("doctor availability API forwards clinic, doctor and version without trusting an actor in the body", async (t) => {
  const { app, calls } = setup(t);
  const read = await app.inject({ url: `${base}/status?doctor_id=${doctor}`, headers });
  assert.equal(read.headers["cache-control"], "no-store");
  assert.deepEqual(read.json(), { statuses: [status] });
  assert.deepEqual(calls[0], { name: "clinic_doctor_availability_status", args: { p_clinic_id: clinic, p_doctor_id: doctor } });
  const save = await app.inject({ method: "POST", url: `${base}/${doctor}`, headers, payload: { available: true, version: 0 } });
  assert.deepEqual(save.json(), status);
  assert.deepEqual(calls[1], { name: "clinic_doctor_availability_save",
    args: { p_clinic_id: clinic, p_doctor_id: doctor, p_available: true, p_version: 0 } });
  const link = await app.inject({ method: "POST", url: `${base}/${doctor}/account`, headers, payload: { user_id: user, expected_user_id: null } });
  assert.deepEqual(link.json(), { saved: true });
  assert.deepEqual(calls[2].args, { p_clinic_id: clinic, p_doctor_id: doctor, p_user_id: user, p_expected_user_id: null });
  const unlink = await app.inject({ method: "POST", url: `${base}/${doctor}/account`, headers, payload: { user_id: null, expected_user_id: user } });
  assert.equal(unlink.statusCode, 200);
  assert.equal(calls[3].args.p_user_id, null);
});
test("doctor availability API rejects malformed fields before calling the database", async (t) => {
  const { app, calls } = setup(t);
  for (const payload of [{ available: true }, { available: null, version: 0 }, { available: "true", version: 0 },
    { available: true, version: null }, { available: true, version: -1 }]) {
    const result = await app.inject({ method: "POST", url: `${base}/${doctor}`, headers, payload });
    assert.equal(result.statusCode, 400);
    assert.match(result.json().message, /doctor availability/);
  }
  assert.equal((await app.inject({ method: "POST", url: `${base}/${doctor}/account`, headers, payload: { user_id: user } })).statusCode, 400);
  assert.equal((await app.inject({ url: `${base}/status?doctor_id=invalid`, headers })).statusCode, 400);
  assert.equal(calls.length, 0);
});
test("doctor availability API surfaces permission, conflict and setup failures rather than an unavailable doctor", async (t) => {
  for (const [code, expected] of [["42501", 403], ["40001", 409], ["P0002", 404], ["PGRST202", 503], ["08006", 502]]) {
    const { app } = setup(t, { code, message: "Request failed." });
    const read = await app.inject({ url: base, headers });
    assert.equal(read.statusCode, expected);
    assert.equal(read.json().doctors, undefined);
    if (code === "PGRST202") assert.match(read.json().message, /existing_clinic_doctor_availability.sql/);
    const save = await app.inject({ method: "POST", url: `${base}/${doctor}`, headers, payload: { available: false, version: 1 } });
    assert.equal(save.statusCode, expected);
  }
});
