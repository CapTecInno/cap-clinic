import { createContext, useContext } from "react";
import type { Permission } from "../config/permissions";

export type StaffRole = "administrator" | "doctor" | "receptionist" | "custom";
export interface StaffProfile {
  user_id: string;
  full_name: string;
  role: StaffRole;
  role_name?: string;
  active: boolean;
  clinic_id: string;
  clinic_name: string;
  permissions: Permission[];
}
interface StaffAccess {
  profile: StaffProfile | null;
  loading: boolean;
  error: string | null;
  accessSetupRequired: boolean;
  clinics: { id: string; name: string }[];
  selectClinic: (id: string) => void;
  updateClinicName: (id: string, name: string) => void;
  can: (permission: Permission) => boolean;
  refreshAccess: () => void;
}
export const StaffAccessContext = createContext<StaffAccess | undefined>(undefined);
export function useStaffAccess() {
  const context = useContext(StaffAccessContext);
  if (!context) throw new Error("useStaffAccess must be used inside StaffAccessProvider");
  return context;
}
