import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "node:http";

process.env.VITE_SUPABASE_URL = "https://example.invalid";
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "test-key";

const { app, default: handler } = await import("../api/[...path].mjs");
const { default: clinicHandler } = await import("../api/clinics/[clinicId]/[...path].mjs");
const server = createServer((request, response) => {
  const routeHandler = request.url?.startsWith("/api/clinics/") ? clinicHandler : handler;
  void routeHandler(request, response);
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

test("Vercel handler serves the API health route", async () => {
  const response = await fetch(`${origin}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("nested Vercel handler serves clinic API routes as JSON", async () => {
  const clinicId = "00000000-0000-4000-8000-000000000001";
  const routes = [
    `/api/clinics/${clinicId}/access`,
    `/api/clinics/${clinicId}/dashboard?date=2026-12-31&timezone=Asia%2FColombo`,
    `/api/clinics/${clinicId}/billing/invoices?from=2026-12-01T00%3A00%3A00Z&to=2026-12-31T00%3A00%3A00Z`,
    `/api/clinics/${clinicId}/doctor-availability`,
    `/api/clinics/${clinicId}/doctors/00000000-0000-4000-8000-000000000002/schedule`,
  ];

  for (const route of routes) {
    const response = await fetch(`${origin}${route}`);
    assert.equal(response.status, 401, route);
    assert.equal(response.headers.get("content-type")?.includes("application/json"), true, route);
  }
});
