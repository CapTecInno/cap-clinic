export const administratorPermissions = [
  "dashboard.view", "patients.view", "patients.create", "patients.edit",
  "doctors.view", "doctors.create", "doctors.edit", "appointments.view",
  "appointments.create", "appointments.edit", "appointments.status",
  "billing.view", "billing.create", "billing.pay", "settings.view",
];

export function isMissingAccessFunction(error) {
  return error?.code === "PGRST202";
}

export function hasLegacyAdministratorAccess(error, role) {
  return isMissingAccessFunction(error) && (role === "owner" || role === "admin");
}
