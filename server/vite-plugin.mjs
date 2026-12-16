import { loadEnv } from "vite";
import { buildApp } from "./app.mjs";

export function appointmentApiPlugin() {
  const mount = async (server) => {
    const env = loadEnv(server.config.mode, server.config.envDir, "");
    const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
    const key = env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) throw new Error("Set the Supabase URL and publishable key before starting the appointment API.");
    const app = buildApp({ url, key, invitationKey: env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY, invitationRedirect: env.STAFF_INVITE_REDIRECT_URL });
    await app.ready();

    server.middlewares.use((request, response, next) => {
      const path = request.url?.split("?")[0];
      if (path === "/api" || path?.startsWith("/api/")) {
        app.routing(request, response);
        return;
      }
      next();
    });
    server.httpServer.once("close", () => {
      void app.close().catch((error) => {
        app.log.error({ errorCode: error.code }, "Unable to close the appointment API");
      });
    });
  };
  return {
    name: "cap-clinic-appointment-api",
    configureServer: mount,
    configurePreviewServer: mount,
  };
}
