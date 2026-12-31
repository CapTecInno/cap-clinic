import Fastify, { LogController } from "fastify";
import { createClient } from "@supabase/supabase-js";
import { databaseError } from "./database-error.mjs";
import { registerBillingRoutes } from "./billing.mjs";
import { registerDashboardRoutes } from "./dashboard.mjs";
import { registerStaffRoutes } from "./staff.mjs";
import { registerRoleRoutes } from "./roles.mjs";
import { registerDoctorAvailabilityRoutes } from "./doctor-availability.mjs";
import { registerDoctorScheduleRoutes } from "./doctor-schedules.mjs";

const uuid = { type: "string", format: "uuid" };
const params = { type: "object", required: ["clinicId"], properties: { clinicId: uuid } };
const statuses = ["scheduled", "confirmed", "checked_in", "in_progress", "completed", "cancelled", "no_show"];

export function buildApp({ url, key, clientFactory = createClient, logger = true, invitationKey, invitationRedirect, invitationClientFactory = createClient }) {
  const app = Fastify({ logger, logController: new LogController({ disableRequestLogging: true }), bodyLimit: 16384, requestTimeout: 15000 });
  app.decorateRequest("database", null);
  app.decorateRequest("userId", null);
  app.setErrorHandler((error, request, reply) => {
    const feature = request.routeOptions.url?.endsWith("/schedule") ? "doctor schedule"
      : request.routeOptions.url?.includes("/doctor-availability") ? "doctor availability"
      : /\/(access|staff|roles)(\/|$)/.test(request.routeOptions.url || "") ? "staff" : request.routeOptions.url?.includes("/billing") ? "billing"
      : request.routeOptions.url?.endsWith("/dashboard") ? "dashboard" : "appointment";
    if (error.validation) return reply.code(400).send({ message: `Check the ${feature} fields and try again.` });
    const status = error.statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.code(status).send({ message: status === 413 ? "The request is too large." : "Invalid request." });
    }
    request.log.error({ errorCode: error.code }, "Clinic API request failed");
    return reply.code(500).send({ message: `The ${feature} service is unavailable. Please try again.` });
  });
  app.get("/api/health", async () => ({ status: "ok" }));

  app.register(async (secured) => {
    secured.addHook("preHandler", async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      const authorization = request.headers.authorization;
      if (!authorization?.startsWith("Bearer ") || authorization.length > 8192) {
        return reply.code(401).send({ message: request.routeOptions.url?.endsWith("/schedule") ? "Sign in to view doctor schedules."
          : request.routeOptions.url?.includes("/doctor-availability") ? "Sign in to view doctor availability."
          : request.routeOptions.url?.includes("/billing") ? "Sign in to manage billing."
          : request.routeOptions.url?.endsWith("/dashboard") ? "Sign in to view the dashboard." : "Sign in to manage appointments." });
      }
      const database = clientFactory(url, key, {
        global: {
          headers: { Authorization: authorization },
          fetch: (input, init) => fetch(input, {
            ...init,
            signal: init?.signal
              ? AbortSignal.any([init.signal, AbortSignal.timeout(12000)])
              : AbortSignal.timeout(12000),
          }),
        },
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const result = await database.auth.getUser(authorization.slice(7));
      if (result.error && (result.error.status === 0 || result.error.status >= 500)) {
        request.log.warn({ authStatus: result.error.status }, "Clinic authentication service unavailable");
        return reply.code(503).send({ message: "The sign-in service is temporarily unavailable. Please try again." });
      }
      if (result.error || !result.data.user) {
        return reply.code(401).send({ message: "Your session has expired. Sign in again." });
      }
      request.database = database;
      request.userId = result.data.user.id;
    });

    registerBillingRoutes(secured);
    registerDashboardRoutes(secured);
    registerStaffRoutes(secured, { url, invitationKey, invitationRedirect, invitationClientFactory });
    registerRoleRoutes(secured);
    registerDoctorAvailabilityRoutes(secured);
    registerDoctorScheduleRoutes(secured);

    secured.get("/api/clinics/:clinicId/appointments", {
      schema: {
        params,
        querystring: {
          type: "object", required: ["from", "to"], additionalProperties: false,
          properties: { from: { type: "string", format: "date-time" }, to: { type: "string", format: "date-time" } },
        },
      },
    }, async (request, reply) => {
      const { from, to } = request.query;
      if (Date.parse(to) <= Date.parse(from) || Date.parse(to) - Date.parse(from) > 32 * 86400000) {
        return reply.code(400).send({ message: "Choose a date range of up to 32 days." });
      }
      const appointments = [];
      for (let offset = 0; offset < 10000; offset += 1000) {
        const { data, error } = await request.database.rpc("clinic_appointment_list", {
          p_clinic_id: request.params.clinicId, p_from: from, p_to: to,
        }).range(offset, offset + 999);
        if (error) return databaseError(error, reply, request.log);
        appointments.push(...data);
        if (data.length < 1000) return { appointments };
      }
      return reply.code(422).send({ message: "Too many appointments. Choose a shorter date range." });
    });

    secured.get("/api/clinics/:clinicId/appointment-options", {
      schema: {
        params,
        querystring: {
          type: "object", required: ["kind"], additionalProperties: false,
          properties: { kind: { enum: ["patients", "doctors"] }, search: { type: "string", maxLength: 100, default: "" } },
        },
      },
    }, async (request, reply) => {
      const { data, error } = await request.database.rpc("clinic_appointment_options", {
        p_clinic_id: request.params.clinicId, p_kind: request.query.kind, p_search: request.query.search,
      });
      if (error) return databaseError(error, reply, request.log);
      return { options: data };
    });

    secured.post("/api/clinics/:clinicId/appointments", {
      schema: {
        params,
        body: {
          type: "object", additionalProperties: false,
          required: ["patient_id", "doctor_id", "appointment_date", "duration_minutes", "status"],
          properties: {
            id: uuid, schedule_version: { type: "integer", minimum: 1 },
            patient_id: uuid, doctor_id: uuid, appointment_date: { type: "string", format: "date-time" },
            duration_minutes: { type: "integer", minimum: 5, maximum: 480 },
            status: { enum: statuses }, reason: { type: "string", maxLength: 2000, default: "" },
          },
        },
      },
    }, async (request, reply) => {
      const body = request.body;
      if (Boolean(body.id) !== Boolean(body.schedule_version)) {
        return reply.code(400).send({ message: "An appointment ID and version are both required when editing." });
      }
      const { data, error } = await request.database.rpc("clinic_appointment_save", {
        p_clinic_id: request.params.clinicId, p_id: body.id || null, p_version: body.schedule_version || null,
        p_patient_id: body.patient_id, p_doctor_id: body.doctor_id, p_start: body.appointment_date,
        p_duration: body.duration_minutes, p_status: body.status, p_reason: body.reason,
      });
      if (error) return databaseError(error, reply, request.log);
      return reply.code(body.id ? 200 : 201).send({ id: data });
    });

    secured.post("/api/clinics/:clinicId/appointments/:id/status", {
      schema: {
        params: { type: "object", required: ["clinicId", "id"], properties: { clinicId: uuid, id: uuid } },
        body: {
          type: "object", required: ["schedule_version", "status"], additionalProperties: false,
          properties: { schedule_version: { type: "integer", minimum: 1 }, status: { enum: statuses } },
        },
      },
    }, async (request, reply) => {
      const { data, error } = await request.database.rpc("clinic_appointment_status", {
        p_clinic_id: request.params.clinicId, p_id: request.params.id,
        p_version: request.body.schedule_version, p_status: request.body.status,
      });
      if (error) return databaseError(error, reply, request.log);
      return { id: data };
    });
  });
  return app;
}
