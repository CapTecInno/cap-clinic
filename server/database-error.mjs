export function databaseError(error, reply, log, feature = "appointments") {
  const status = { "42501": 403, P0002: 404, "23P01": 409, "40001": 409, "22023": 400 }[error.code];
  if (status) return reply.code(status).send({ message: error.message });
  const billing = feature === "billing";
  const label = feature === "schedules" ? "Doctor schedule" : feature === "availability" ? "Doctor availability" : billing ? "Billing" : feature === "dashboard" ? "Dashboard" : feature === "access" || feature === "signup" ? "Staff access" : feature === "roles" ? "Role management" : "Appointment";
  log.error({ databaseCode: error.code }, `${label} database request failed`);
  if (error.code === "PGRST202" || error.code === "42703" || error.code === "42P01") {
    if (feature === "schedules") return reply.code(503).send({ message: "Doctor schedules need database setup. Apply existing_clinic_doctor_schedules.sql after the doctor availability upgrade, then reload." });
    if (feature === "availability") return reply.code(503).send({ message: "Doctor availability needs database setup. Apply existing_clinic_doctor_availability.sql after the access and custom roles upgrades, then reload." });
    if (feature === "roles") return reply.code(503).send({ message: "Custom role management needs database setup. Apply existing_clinic_roles.sql after the access upgrade, then reload." });
    if (feature === "signup") return reply.code(503).send({ message: "Self-registration requests need database setup. Review and apply existing_clinic_self_registration.sql after the access upgrade." });
    if (feature === "access") return reply.code(503).send({ message: "Staff permissions need database setup. Ask your administrator to review and apply existing_clinic_access.sql after the numbering, appointment and billing upgrades." });
    if (feature === "dashboard") return reply.code(503).send({ message: "The dashboard needs compatible clinic tables. Contact your administrator." });
    return reply.code(503).send({ message: billing
      ? "Billing needs database setup. Ask your administrator to apply the billing SQL script."
      : "Appointment scheduling needs database setup. Ask your administrator to apply the appointment SQL script." });
  }
  return reply.code(502).send({ message: `The ${label.toLowerCase()} service could not complete the request. Please try again.` });
}
