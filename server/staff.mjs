import { databaseError } from "./database-error.mjs";
import { administratorPermissions, hasLegacyAdministratorAccess, isMissingAccessFunction } from "./permissions.mjs";

const uuid = { type: "string", format: "uuid" };
const role = { enum: ["admin", "doctor", "receptionist"] };
const params = { type: "object", required: ["clinicId"], properties: { clinicId: uuid } };
export function registerStaffRoutes(app, { url, invitationKey, invitationRedirect, invitationClientFactory }) {
  const rpc = async (request, reply, name, args = {}) => {
    const result = await request.database.rpc(name, { p_clinic_id: request.params.clinicId, ...args });
    if (result.error) {
      const feature = name.startsWith("clinic_signup_") ? "signup"
        : name.includes("_custom_") || name === "clinic_staff_assign_custom_role" ? "roles" : "access";
      databaseError(result.error, reply, request.log, feature);
      return null;
    }
    return result;
  };
  app.get("/api/clinics/:clinicId/access", { schema: { params } }, async (request, reply) => {
    const result = await request.database.rpc("clinic_access_me", { p_clinic_id: request.params.clinicId });
    if (!result.error) return result.data;
    if (isMissingAccessFunction(result.error)) {
      const membership = await request.database.from("clinic_members").select("role")
        .eq("clinic_id", request.params.clinicId).eq("user_id", request.userId).maybeSingle();
      if (membership.error) return databaseError(membership.error, reply, request.log, "access");
      if (hasLegacyAdministratorAccess(result.error, membership.data?.role)) {
        request.log.warn({ databaseCode: result.error.code }, "Existing administrator access retained pending staff permissions setup");
        return { role: "administrator", permissions: administratorPermissions, setupRequired: true };
      }
    }
    return databaseError(result.error, reply, request.log, "access");
  });
  app.get("/api/clinics/:clinicId/access/definitions", { schema: { params } }, async (request, reply) => {
    const result = await rpc(request, reply, "clinic_access_definitions");
    if (result) return result.data;
  });
  app.post("/api/clinics/:clinicId/access/definitions", { schema: { params, body: {
    type: "object", additionalProperties: false, required: ["version", "roles"],
    properties: {
      version: { type: "integer", minimum: 1 },
      roles: { type: "object", additionalProperties: false, required: ["doctor", "receptionist"], properties:
        Object.fromEntries(["doctor", "receptionist"].map((key) => [key, { type: "array", maxItems: 15, uniqueItems: true, items: { type: "string", maxLength: 40 } }])) },
    },
  } } }, async (request, reply) => {
    const result = await rpc(request, reply, "clinic_access_save", { p_version: request.body.version, p_roles: request.body.roles });
    if (result) return { saved: true };
  });
  app.get("/api/clinics/:clinicId/staff", { schema: { params } }, async (request, reply) => {
    const result = await rpc(request, reply, "clinic_staff_list");
    if (result) return result.data;
  });
  app.get("/api/clinics/:clinicId/staff/signup-requests", { schema: { params } }, async (request, reply) => {
    const result = await rpc(request, reply, "clinic_signup_list");
    if (result) return { requests: result.data };
  });
  app.post("/api/clinics/:clinicId/staff/signup-requests/assign", { schema: { params, body: {
    type: "object", additionalProperties: false, required: ["user_id", "role"], properties: { user_id: uuid, role },
  } } }, async (request, reply) => {
    const result = await rpc(request, reply, "clinic_signup_assign", {
      p_user_id: request.body.user_id, p_role: request.body.role,
    });
    if (result) return { assigned: true };
  });
  app.post("/api/clinics/:clinicId/staff/signup-requests/decline", { schema: { params, body: {
    type: "object", additionalProperties: false, required: ["user_id"], properties: { user_id: uuid },
  } } }, async (request, reply) => {
    const result = await rpc(request, reply, "clinic_signup_decline", { p_user_id: request.body.user_id });
    if (result) return { declined: true };
  });
  app.post("/api/clinics/:clinicId/staff/role", { schema: { params, body: {
    type: "object", additionalProperties: false, required: ["user_id", "role"], properties: { user_id: uuid, role, custom_role_id: uuid },
  } } }, async (request, reply) => {
    if (request.body.custom_role_id && request.body.role !== "doctor") return reply.code(400).send({ message: "Choose either a system role or a custom role." });
    const result = await rpc(request, reply, request.body.custom_role_id ? "clinic_staff_assign_custom_role" : "clinic_staff_role",
      { p_user_id: request.body.user_id, ...(request.body.custom_role_id ? { p_role_id: request.body.custom_role_id } : { p_role: request.body.role }) });
    if (result) return { saved: true };
  });
  app.post("/api/clinics/:clinicId/staff/invitations/close", { schema: { params, body: {
    type: "object", additionalProperties: false, required: ["id"], properties: { id: uuid },
  } } }, async (request, reply) => {
    const result = await rpc(request, reply, "clinic_staff_invite_close", { p_id: request.body.id, p_state: "cancelled" });
    if (result) return { saved: true };
  });
  app.post("/api/clinics/:clinicId/staff/invitations", { schema: { params, body: {
    type: "object", additionalProperties: false, required: ["email", "role", "request_key"],
    properties: { email: { type: "string", format: "email", maxLength: 254 }, role, custom_role_id: uuid, request_key: uuid },
  } } }, async (request, reply) => {
    if (request.body.custom_role_id && request.body.role !== "doctor") return reply.code(400).send({ message: "Choose either a system role or a custom role." });
    const permitted = await rpc(request, reply, "clinic_require_permission", { p_permission: "settings.view" });
    if (!permitted) return;
    let redirect;
    try { redirect = invitationRedirect ? new URL(invitationRedirect) : null; }
    catch (error) { if (!(error instanceof TypeError)) throw error; }
    if (!invitationKey || !redirect || redirect.pathname !== "/set-password" || redirect.username || redirect.password
      || (redirect.protocol !== "https:" && !(redirect.protocol === "http:" && ["localhost", "127.0.0.1"].includes(redirect.hostname)))) {
      return reply.code(503).send({ message: "Invitations need the server-only SUPABASE_SECRET_KEY and an allowed STAFF_INVITE_REDIRECT_URL ending in /set-password. Ask your administrator to configure them." });
    }
    const prepared = await rpc(request, reply, request.body.custom_role_id ? "clinic_staff_invite_custom_prepare" : "clinic_staff_invite_prepare", {
      p_email: request.body.email, p_request_key: request.body.request_key,
      ...(request.body.custom_role_id ? { p_role_id: request.body.custom_role_id } : { p_role: request.body.role }),
    });
    if (!prepared) return;
    const invitation = prepared.data;
    if (invitation.state === "complete") return { invited: true };
    if (!invitation.dispatch) {
      const recovered = await rpc(request, reply, "clinic_staff_invite_finish", { p_id: invitation.id, p_user_id: null });
      if (recovered) return { invited: true };
      return;
    }
    const admin = invitationClientFactory(url, invitationKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(12000) }) },
    });
    let delivery;
    try { delivery = await admin.auth.admin.inviteUserByEmail(invitation.email, { redirectTo: redirect.href }); }
    catch (error) {
      request.log.error({ errorCode: error.code }, "Staff invitation delivery could not be confirmed");
      return reply.code(502).send({ message: "Invitation delivery could not be confirmed. Use Check delivery in Staff access; retrying will not send another email." });
    }
    if (delivery.error) {
      request.log.warn({ authCode: delivery.error.code }, "Staff invitation rejected");
      if (delivery.error.status >= 400 && delivery.error.status < 500 && delivery.error.status !== 429) {
        const closed = await rpc(request, reply, "clinic_staff_invite_close", { p_id: invitation.id, p_state: "failed" });
        if (!closed) return;
      }
      return reply.code(502).send({ message: "Supabase did not confirm the invitation. The address may already be registered, or email delivery may need configuration. No new clinic access has been confirmed; refresh Staff access." });
    }
    if (!delivery.data.user?.id) return reply.code(502).send({ message: "The invitation service returned no account. Check delivery before retrying." });
    const finished = await rpc(request, reply, "clinic_staff_invite_finish", { p_id: invitation.id, p_user_id: delivery.data.user.id });
    if (finished) return reply.code(201).send({ invited: true });
  });
}
