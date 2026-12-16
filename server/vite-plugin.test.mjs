import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createServer, preview } from "vite";
import { appointmentApiPlugin } from "./vite-plugin.mjs";

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), "cap-clinic-api-test-"));
  const originalUrl = process.env.SUPABASE_URL;
  const originalKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  process.env.SUPABASE_URL = "https://example.invalid";
  process.env.SUPABASE_PUBLISHABLE_KEY = "test-key";
  t.after(async () => {
    if (originalUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.SUPABASE_PUBLISHABLE_KEY;
    else process.env.SUPABASE_PUBLISHABLE_KEY = originalKey;
    await rm(root, { recursive: true, force: true });
  });
  return root;
}

async function checkApi(server) {
  const address = server.httpServer.address();
  const origin = `http://127.0.0.1:${address.port}`;
  const health = await fetch(`${origin}/api/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: "ok" });
  const options = await fetch(`${origin}/api/clinics/10000000-0000-4000-8000-000000000001/appointment-options?kind=patients`);
  assert.equal(options.status, 401);
  assert.match(options.headers.get("content-type"), /application\/json/);
  assert.equal((await options.json()).message, "Sign in to manage appointments.");
  const missing = await fetch(`${origin}/api/does-not-exist`);
  assert.equal(missing.status, 404);
  assert.match(missing.headers.get("content-type"), /application\/json/);
}

test("npm dev serves the appointment API without a separate Node listener", async (t) => {
  const root = await setup(t);
  const server = await createServer({
    root, configFile: false, logLevel: "silent",
    plugins: [appointmentApiPlugin()],
    server: { port: 0, host: "127.0.0.1" },
    optimizeDeps: { disabled: true },
  });
  t.after(() => server.close());
  await server.listen();
  await checkApi(server);
});

test("preview also serves JSON API routes instead of the frontend HTML fallback", async (t) => {
  const root = await setup(t);
  await mkdir(join(root, "dist"));
  await writeFile(join(root, "dist", "index.html"), "<!doctype html><title>Test frontend</title>");
  const server = await preview({
    root, configFile: false, logLevel: "silent",
    plugins: [appointmentApiPlugin()],
    preview: { port: 0, host: "127.0.0.1" },
  });
  t.after(() => new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve())));
  await checkApi(server);
});
