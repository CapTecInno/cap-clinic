import { buildApp } from "./app.mjs";

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) throw new Error("Set the Supabase URL and publishable key before starting the API.");
const port = Number(process.env.API_PORT || 3001);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("API_PORT must be a valid port.");
const app = buildApp({ url, key, invitationKey: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY, invitationRedirect: process.env.STAFF_INVITE_REDIRECT_URL });
await app.listen({ port, host: process.env.API_HOST || "127.0.0.1" });
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => { void app.close(); });
}
