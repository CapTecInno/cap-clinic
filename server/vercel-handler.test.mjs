import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "node:http";

process.env.VITE_SUPABASE_URL = "https://example.invalid";
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "test-key";

const { app, default: handler } = await import("../api/[...path].mjs");
const server = createServer((request, response) => {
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

test("Vercel handler serves the API health route", async () => {
  const response = await fetch(`${origin}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});
