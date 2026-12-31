import { databaseError } from "./database-error.mjs";

const uuid = { type: "string", format: "uuid" };
const params = { type: "object", required: ["clinicId", "doctorId"], properties: { clinicId: uuid, doctorId: uuid } };
const time = { type: "string", pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" };
export function registerDoctorScheduleRoutes(app) {
  app.get("/api/clinics/:clinicId/doctors/:doctorId/schedule", { schema: { params } }, async (request, reply) => {
    const { data, error } = await request.database.rpc("clinic_doctor_schedule_get", {
      p_clinic_id: request.params.clinicId, p_doctor_id: request.params.doctorId,
    });
    if (error) return databaseError(error, reply, request.log, "schedules");
    return data;
  });
  app.post("/api/clinics/:clinicId/doctors/:doctorId/schedule", {
    preValidation: async (request, reply) => {
      const body = request.body;
      if (!Number.isInteger(body?.version) || !Array.isArray(body?.weekly)
        || body.weekly.some((day) => !day || !Number.isInteger(day.weekday)
          || typeof day.start_time !== "string" || typeof day.end_time !== "string")) {
        return reply.code(400).send({ message: "Provide a doctor schedule version and valid weekly hours." });
      }
    },
    schema: { params, body: {
      type: "object", additionalProperties: false, required: ["version", "weekly"],
      properties: {
        version: { type: "integer", minimum: 0 },
        weekly: { type: "array", maxItems: 7, items: {
          type: "object", additionalProperties: false, required: ["weekday", "start_time", "end_time"],
          properties: { weekday: { type: "integer", minimum: 0, maximum: 6 }, start_time: time, end_time: time },
        } },
      },
    } },
  }, async (request, reply) => {
    const { data, error } = await request.database.rpc("clinic_doctor_schedule_save", {
      p_clinic_id: request.params.clinicId, p_doctor_id: request.params.doctorId,
      p_version: request.body.version, p_weekly: request.body.weekly,
    });
    if (error) return databaseError(error, reply, request.log, "schedules");
    return data;
  });
}
