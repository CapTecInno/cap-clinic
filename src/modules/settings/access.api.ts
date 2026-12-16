import { clinicApi } from "../../services/clinicApi";
import type { EditableRole, Permission } from "../../config/permissions";

export interface AccessDefinitions { version: number; roles: Record<EditableRole, Permission[]> }
export interface RoleAssignment { role: "admin" | EditableRole; custom_role_id?: string | null }
export interface CustomRole { id: string; name: string; description: string; permissions: Permission[]; version: number }
export type CustomRoleValues = Pick<CustomRole, "name" | "description" | "permissions">;
export interface StaffMember { user_id: string; email: string; full_name: string; role: "owner" | "admin" | EditableRole; custom_role_id?: string | null; role_name?: string | null; last_sign_in_at: string | null }
export interface StaffInvitation extends RoleAssignment { id: string; email: string; role_name?: string | null; state: string; request_key: string; created_at: string }
export interface StaffDirectory { staff: StaffMember[]; invitations: StaffInvitation[] }
export interface SignupRequest { user_id: string; email: string; full_name: string; requested_at: string }
const base = (id: string) => `/clinics/${id}`;
export const accessApi = {
  me: (id: string, signal?: AbortSignal) => clinicApi<{ role: "administrator" | "custom" | EditableRole; role_name?: string; permissions: Permission[]; setupRequired?: boolean }>(`${base(id)}/access`, signal),
  roles: (id: string, signal?: AbortSignal) => clinicApi<{ roles: CustomRole[] }>(`${base(id)}/roles`, signal),
  saveRole: (id: string, values: CustomRoleValues, existing?: Pick<CustomRole, "id" | "version">) => clinicApi<{ id: string }>(
    `${base(id)}/roles${existing ? `/${existing.id}` : ""}`, undefined, existing ? { ...values, version: existing.version } : values),
  definitions: (id: string, signal?: AbortSignal) => clinicApi<AccessDefinitions>(`${base(id)}/access/definitions`, signal),
  save: (id: string, body: AccessDefinitions) => clinicApi<{ saved: true }>(`${base(id)}/access/definitions`, undefined, body),
  staff: (id: string, signal?: AbortSignal) => clinicApi<StaffDirectory>(`${base(id)}/staff`, signal),
  signupRequests: (id: string, signal?: AbortSignal) => clinicApi<{ requests: SignupRequest[] }>(`${base(id)}/staff/signup-requests`, signal),
  assignSignup: (id: string, user_id: string, role: "admin" | EditableRole) => clinicApi<{ assigned: true }>(`${base(id)}/staff/signup-requests/assign`, undefined, { user_id, role }),
  declineSignup: (id: string, user_id: string) => clinicApi<{ declined: true }>(`${base(id)}/staff/signup-requests/decline`, undefined, { user_id }),
  role: (id: string, user_id: string, assignment: RoleAssignment) => clinicApi<{ saved: true }>(`${base(id)}/staff/role`, undefined, { user_id, ...assignment }),
  invite: (id: string, body: Pick<StaffInvitation, "email" | "role" | "custom_role_id" | "request_key">) => clinicApi<{ invited: true }>(`${base(id)}/staff/invitations`, undefined, { email: body.email, role: body.role, request_key: body.request_key, ...(body.custom_role_id ? { custom_role_id: body.custom_role_id } : {}) }),
  close: (id: string, invitationId: string) => clinicApi<{ saved: true }>(`${base(id)}/staff/invitations/close`, undefined, { id: invitationId }),
};
