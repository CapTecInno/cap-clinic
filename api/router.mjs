import { buildApp } from "../server/app.mjs";

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!url || !key) {
  throw new Error("Set the Supabase URL and publishable key in the Vercel project environment.");
}

export const app = buildApp({
  url,
  key,
  invitationKey: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY,
  invitationRedirect: process.env.STAFF_INVITE_REDIRECT_URL,
});
const ready = app.ready();

export default async function handler(request, response) {
  const requestUrl = new URL(request.url || "/", "http://localhost");
  const apiPath = requestUrl.searchParams.get("__clinic_api_path");

  if (!apiPath || apiPath.startsWith("/") || apiPath.split("/").some((segment) => segment === "." || segment === "..")) {
    response.writeHead(400, { "content-type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({ message: "Invalid clinic API path." }));
    return;
  }

  requestUrl.searchParams.delete("__clinic_api_path");
  request.url = `/api/${apiPath}${requestUrl.search}`;

  await ready;
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      response.removeListener("finish", onFinish);
      response.removeListener("close", onClose);
      response.removeListener("error", onError);
    };
    const onFinish = () => {
      cleanup();
      resolve();
    };
    const onClose = () => {
      cleanup();
      resolve();
    };
    const onError = (error) => {
      cleanup();
      reject(error);
    };
    response.once("finish", onFinish);
    response.once("close", onClose);
    response.once("error", onError);
    app.server.emit("request", request, response);
    if (response.writableEnded) onFinish();
  });
}
