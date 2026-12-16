import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "./app.mjs";

const clinicId = "10000000-0000-4000-8000-000000000001";
const userId = "20000000-0000-4000-8000-000000000001";
const patientId = "30000000-0000-4000-8000-000000000001";
const doctorId = "40000000-0000-4000-8000-000000000001";
const headers = { authorization: "Bearer dashboard-test" };
const path = `/api/clinics/${clinicId}/dashboard`;
const url = `${path}?date=2099-01-05&timezone=Asia%2FColombo`;

function setup(t, options = {}) {
  const calls = [];
  const rpcCalls = [];
  const rows = {
    clinic_members: options.member === false ? [] : [{ clinic_id: clinicId, user_id: userId, role: options.role || "admin" }],
    patients: [{ id: patientId, clinic_id: clinicId, full_name: "Demo Patient", patient_number: "PT0001" }],
    doctors: [{ id: doctorId, clinic_id: clinicId, full_name: "Demo Practitioner" }],
    appointments: options.appointments || [],
  };
  const app = buildApp({
    url: "https://example.invalid", key: "test-key", logger: false,
    clientFactory: () => ({
      auth: { getUser: async () => ({ data: { user: { id: userId } }, error: null }) },
      rpc: async (name, args) => {
        rpcCalls.push({ name, args });
        return { data: null, error: options.permissionError || (options.permissionDenied ? { code: "42501", message: "Dashboard permission denied." } : null) };
      },
      from(table) {
        const query = { table, filters: [], orders: [] };
        const builder = {
          select(columns, config) { query.columns = columns; query.config = config; return this; },
          eq(column, value) { query.filters.push(["eq", column, value]); return this; },
          gte(column, value) { query.filters.push(["gte", column, value]); return this; },
          lt(column, value) { query.filters.push(["lt", column, value]); return this; },
          in(column, value) { query.filters.push(["in", column, value]); return this; },
          order(column) { query.orders.push(column); return this; },
          limit(limit) { query.limit = limit; return this; },
          range(from, to) { query.range = [from, to]; return this; },
          maybeSingle() { query.single = true; return this; },
          then(resolve, reject) {
            calls.push(query);
            if (options.errorTable === table) return Promise.resolve({ data: null, error: { code: "42703", message: "private database detail" } }).then(resolve, reject);
            let data = rows[table].filter((row) => query.filters.every(([op, column, value]) => {
              if (op === "eq") return row[column] === value;
              if (op === "in") return value.includes(row[column]);
              return op === "gte" ? row[column] >= value : row[column] < value;
            }));
            const count = data.length;
            data.sort((a, b) => {
              for (const column of query.orders) {
                if (a[column] !== b[column]) return a[column] < b[column] ? -1 : 1;
              }
              return 0;
            });
            if (query.range) data = data.slice(query.range[0], query.range[1] + 1);
            if (query.limit) data = data.slice(0, query.limit);
            return Promise.resolve({
              data: query.config?.head ? null : query.single ? data[0] || null : data,
              count: options.missingCounts ? null : count, error: null,
            }).then(resolve, reject);
          },
        };
        return builder;
      },
    }),
  });
  t.after(() => app.close());
  return { app, calls, rpcCalls };
}
function visit(id, status, time = "2099-01-05T06:00:00.000Z") {
  return { id: String(id), clinic_id: clinicId, patient_id: patientId, doctor_id: doctorId, status, appointment_date: time };
}

test("dashboard authenticates and checks the verified user's clinic membership before reading records", async (t) => {
  const unauthenticated = setup(t);
  assert.equal((await unauthenticated.app.inject({ url })).statusCode, 401);
  assert.equal(unauthenticated.calls.length, 0);
  for (const options of [{ member: false }, { role: "unknown" }]) {
    const { app, calls } = setup(t, options);
    assert.equal((await app.inject({ url, headers })).statusCode, 403);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].filters, [["eq", "clinic_id", clinicId], ["eq", "user_id", userId]]);
  }
});

test("dashboard rejects invalid calendar dates and timezones without reading clinic records", async (t) => {
  const { app, calls } = setup(t);
  for (const query of ["date=2099-02-30&timezone=Asia%2FColombo", "date=2099-99-99&timezone=UTC", "date=2099-01-05&timezone=Invalid%2FZone"]) {
    assert.equal((await app.inject({ url: `${path}?${query}`, headers })).statusCode, 400);
  }
  assert.equal(calls.length, 0);
});

test("dashboard refuses a role without the dashboard screen grant", async (t) => {
  const { app, calls } = setup(t, { role: "doctor", permissionDenied: true });
  assert.equal((await app.inject({ url, headers })).statusCode, 403);
  assert.equal(calls.length, 1);
});

test("owner and admin dashboards do not depend on configurable staff permission functions", async (t) => {
  for (const role of ["owner", "admin"]) {
    const { app, rpcCalls } = setup(t, { role, permissionError: { code: "PGRST202" } });
    const result = await app.inject({ url, headers });
    assert.equal(result.statusCode, 200);
    assert.equal(rpcCalls.length, 0);
    assert.equal(result.json().patientCount, 1);
  }
  for (const role of ["doctor", "receptionist"]) {
    const { app, calls, rpcCalls } = setup(t, { role, permissionError: { code: "PGRST202" } });
    assert.equal((await app.inject({ url, headers })).statusCode, 503);
    assert.equal(calls.length, 1);
    assert.deepEqual(rpcCalls, [{ name: "clinic_require_permission", args: { p_clinic_id: clinicId, p_permission: "dashboard.view" } }]);
  }
});

test("dashboard uses full-day statuses, clinic-local dates and a bounded active schedule", async (t) => {
  const statuses = ["scheduled", "confirmed", "checked_in", "in_progress", "completed", "cancelled", "no_show", "legacy", "scheduled", "scheduled", "scheduled"];
  const appointments = statuses.map((status, index) => visit(index, status, new Date(Date.parse("2099-01-04T19:00:00Z") + index * 3600000).toISOString()));
  appointments.push(visit("previous-day", "completed", "2099-01-04T06:00:00.000Z"));
  appointments.push(visit("outside-window", "completed", "2098-12-28T06:00:00.000Z"));
  appointments.push(visit("next-day", "scheduled", "2099-01-05T19:00:00.000Z"));
  appointments.push({ ...visit("other-clinic", "scheduled"), clinic_id: "unrelated-clinic" });
  const { app, calls } = setup(t, { appointments });
  const response = await app.inject({ url, headers });
  assert.equal(response.statusCode, 200);
  const result = response.json();
  assert.deepEqual(result.flow, { scheduled: 5, waiting: 1, inConsultation: 1, completed: 1, cancelled: 1, noShow: 1, other: 1 });
  assert.equal(result.patientCount, 1);
  assert.equal(result.doctorCount, 1);
  assert.equal(result.week.length, 7);
  assert.deepEqual(result.week[6], { date: "2099-01-05", appointments: 11, completed: 1 });
  assert.deepEqual(result.week[5], { date: "2099-01-04", appointments: 1, completed: 1 });
  assert.equal(result.schedule.length, 6);
  assert.equal(result.schedule[0].patient_name, "Demo Patient");
  assert.equal(result.schedule[0].patient_number, "PT0001");
  assert.equal(result.schedule[0].doctor_name, "Demo Practitioner");
  assert.ok(result.schedule.every((item) => ["scheduled", "confirmed", "checked_in", "in_progress"].includes(item.status)));
  assert.ok(calls.every((query) => query.filters.some(([op, column, value]) => op === "eq" && column === "clinic_id" && value === clinicId)));
});

test("dashboard loads more than one database page instead of undercounting activity", async (t) => {
  const appointments = Array.from({ length: 1001 }, (_, index) => visit(index, "scheduled"));
  const { app, calls } = setup(t, { appointments });
  const response = await app.inject({ url, headers });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().flow.scheduled, 1001);
  assert.equal(response.json().week[6].appointments, 1001);
  assert.deepEqual(calls.filter((query) => query.range).map((query) => query.range), [[0, 999], [1000, 1999]]);
});

test("dashboard respects a DST calendar day rather than assuming every day is 24 hours", async (t) => {
  const { app, calls } = setup(t);
  assert.equal((await app.inject({ url: `${path}?date=2026-03-08&timezone=America%2FNew_York`, headers })).statusCode, 200);
  const schedule = calls.find((query) => query.limit === 6);
  assert.ok(schedule.filters.some(([op, column, value]) => op === "gte" && column === "appointment_date" && value === "2026-03-08T05:00:00.000Z"));
  assert.ok(schedule.filters.some(([op, column, value]) => op === "lt" && column === "appointment_date" && value === "2026-03-09T04:00:00.000Z"));
});

test("dashboard reports unavailable or excessive activity rather than showing partial or invented totals", async (t) => {
  const missing = setup(t, { missingCounts: true });
  assert.equal((await missing.app.inject({ url, headers })).statusCode, 502);
  const failed = setup(t, { errorTable: "appointments" });
  const failure = await failed.app.inject({ url, headers });
  assert.equal(failure.statusCode, 503);
  assert.match(failure.json().message, /dashboard.*compatible clinic tables/i);
  assert.ok(!failure.body.includes("private database detail"));
  const large = setup(t, { appointments: Array.from({ length: 10001 }, (_, index) => visit(index, "scheduled")) });
  assert.equal((await large.app.inject({ url, headers })).statusCode, 422);
});
