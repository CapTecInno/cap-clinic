export const permissionScreens = [
  { label: "Dashboard", key: "dashboard", actions: ["view"] },
  { label: "Patients", key: "patients", actions: ["view", "create", "edit"] },
  { label: "Doctors", key: "doctors", actions: ["view", "create", "edit"] },
  { label: "Appointments", key: "appointments", actions: ["view", "create", "edit", "status"] },
  { label: "Billing", key: "billing", actions: ["view", "create", "pay"] },
  { label: "Settings (administrator only)", key: "settings", actions: ["view"] },
] as const;
export type Permission = "dashboard.view" | "patients.view" | "patients.create" | "patients.edit"
  | "doctors.view" | "doctors.create" | "doctors.edit" | "appointments.view"
  | "appointments.create" | "appointments.edit" | "appointments.status" | "billing.view"
  | "billing.create" | "billing.pay" | "settings.view";
export type EditableRole = "doctor" | "receptionist";
