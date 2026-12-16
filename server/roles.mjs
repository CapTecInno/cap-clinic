import { databaseError } from "./database-error.mjs";

const uuid = { type: "string", format: "uuid" };
const properties = {
  name: { type: "string", minLength: 1, maxLength: 80 },
  description: { type: "string", maxLength: 300 },
  permissions: { type: "array", maxItems: 14, uniqueItems: true, items: { type: "string", maxLength: 40 } },
};
export function registerRoleRoutes(app) {
  app.get("/api/clinics/:clinicId/roles", {
    schema: { params: { type: "object", required: ["clinicId"], properties: { clinicId: uuid } } },
  }, async (request, reply) => {
    const result = await request.database.rpc("clinic_role_list", { p_clinic_id: request.params.clinicId });
    if (result.error) return databaseError(result.error, reply, request.log, "roles");
    return result.data;
  });
  for (const edit of [false, true]) {
    app.post(`/api/clinics/:clinicId/roles${edit ? "/:roleId" : ""}`, {
      schema: {
        params: { type: "object", required: edit ? ["clinicId", "roleId"] : ["clinicId"], properties: { clinicId: uuid, ...(edit ? { roleId: uuid } : {}) } },
        body: { type: "object", additionalProperties: false, required: ["name", "description", "permissions", ...(edit ? ["version"] : [])],
          properties: { ...properties, ...(edit ? { version: { type: "integer", minimum: 1 } } : {}) } },
      },
    }, async (request, reply) => {
      const body = request.body;
      const result = await request.database.rpc("clinic_role_save", {
        p_clinic_id: request.params.clinicId, p_id: edit ? request.params.roleId : null,
        p_version: edit ? body.version : null, p_name: body.name, p_description: body.description, p_permissions: body.permissions,
      });
      if (result.error) return databaseError(result.error, reply, request.log, "roles");
      return reply.code(edit ? 200 : 201).send({ id: result.data });
    });
  }
}
