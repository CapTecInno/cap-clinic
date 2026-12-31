import { databaseError } from "./database-error.mjs";

const uuid = { type: "string", format: "uuid" };
const params = { type: "object", required: ["clinicId"], properties: { clinicId: uuid } };
const doctorParams = { type: "object", required: ["clinicId", "doctorId"], properties: { clinicId: uuid, doctorId: uuid } };
export function registerDoctorAvailabilityRoutes(app) {
  app.get("/api/clinics/:clinicId/doctor-availability", { schema: { params } }, async (request, reply) => {
    const { data, error } = await request.database.rpc("clinic_doctor_availability_list", { p_clinic_id: request.params.clinicId });
    if (error) return databaseError(error, reply, request.log, "availability");
    return data;
  });
  app.get("/api/clinics/:clinicId/doctor-availability/status", { schema: {
    params, querystring: { type: "object", additionalProperties: false, properties: { doctor_id: uuid } },
  } }, async (request, reply) => {
    const statuses = [];
    for (let offset = 0; offset < 10000; offset += 1000) {
      const { data, error } = await request.database.rpc("clinic_doctor_availability_status", {
        p_clinic_id: request.params.clinicId, p_doctor_id: request.query.doctor_id || null,
      }).range(offset, offset + 999);
      if (error) return databaseError(error, reply, request.log, "availability");
      statuses.push(...data);
      if (data.length < 1000) return { statuses };
    }
    return reply.code(422).send({ message: "Too many doctors. Contact your clinic administrator." });
  });
  app.post("/api/clinics/:clinicId/doctor-availability/:doctorId", {
    preValidation: async (request, reply) => {
      if (typeof request.body?.available !== "boolean" || !Number.isInteger(request.body?.version)) {
        return reply.code(400).send({ message: "Provide a doctor availability status and its current version." });
      }
    },
    schema: {
    params: doctorParams, body: {
      type: "object", additionalProperties: false, required: ["available", "version"],
      properties: { available: { type: "boolean" }, version: { type: "integer", minimum: 0 } },
    },
  } }, async (request, reply) => {
    const { data, error } = await request.database.rpc("clinic_doctor_availability_save", {
      p_clinic_id: request.params.clinicId, p_doctor_id: request.params.doctorId,
      p_available: request.body.available, p_version: request.body.version,
    });
    if (error) return databaseError(error, reply, request.log, "availability");
    return data;
  });
  app.post("/api/clinics/:clinicId/doctor-availability/:doctorId/account", { schema: {
    params: doctorParams, body: {
      type: "object", additionalProperties: false, required: ["user_id", "expected_user_id"],
      properties: { user_id: { ...uuid, nullable: true }, expected_user_id: { ...uuid, nullable: true } },
    },
  } }, async (request, reply) => {
    const { error } = await request.database.rpc("clinic_doctor_account_link", {
      p_clinic_id: request.params.clinicId, p_doctor_id: request.params.doctorId,
      p_user_id: request.body.user_id, p_expected_user_id: request.body.expected_user_id,
    });
    if (error) return databaseError(error, reply, request.log, "availability");
    return { saved: true };
  });
}
