import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "node:http";

process.env.VITE_SUPABASE_URL = "https://example.invalid";
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "test-key";

const { app, default: handler } = await import("../api/router.mjs");
const server = createServer((request, response) => {
  const originalUrl = new URL(request.url, "http://localhost");
  const apiPath = originalUrl.pathname.slice("/api/".length);
  const rewrittenUrl = new URL("/api/router", "http://localhost");
  rewrittenUrl.searchParams.set("__clinic_api_path", apiPath);
  originalUrl.searchParams.forEach((value, key) => rewrittenUrl.searchParams.append(key, value));
  request.url = `${rewrittenUrl.pathname}${rewrittenUrl.search}`;
  void handler(request, response);
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
const origin = `http://127.0.0.1:${address.port}`;

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
  await app.close();
});

test("Vercel rewrite routes health requests to the API handler", async () => {
  const response = await fetch(`${origin}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("Vercel rewrite preserves nested clinic API paths and query parameters", async () => {
  const clinicId = "00000000-0000-4000-8000-000000000001";
  const doctorId = "00000000-0000-4000-8000-000000000002";
  const routes = [
    `/api/clinics/${clinicId}/access`,
    `/api/clinics/${clinicId}/dashboard?date=2026-12-31&timezone=Asia%2FColombo`,
    `/api/clinics/${clinicId}/billing/invoices?from=2026-12-01T00%3A00%3A00Z&to=2026-12-31T00%3A00%3A00Z`,
    `/api/clinics/${clinicId}/doctor-availability`,
    `/api/clinics/${clinicId}/doctor-availability/status?doctor_id=${doctorId}`,
    `/api/clinics/${clinicId}/doctors/${doctorId}/schedule`,
    `/api/clinics/${clinicId}/staff/signup-requests`,
  ];

  for (const route of routes) {
    const response = await fetch(`${origin}${route}`);
    assert.equal(response.status, 401, route);
    assert.equal(response.headers.get("content-type")?.includes("application/json"), true, route);
  }
});
