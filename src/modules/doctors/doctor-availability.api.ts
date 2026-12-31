import { clinicApi } from "../../services/clinicApi";

export interface DoctorAvailability {
  doctor_id: string;
  available: boolean;
  recorded_at: string | null;
  version: number;
}
export interface AvailabilityDoctor extends DoctorAvailability {
  full_name: string;
  specialization: string | null;
  user_id: string | null;
}
export interface DoctorAccount { user_id: string; full_name: string; email: string }
export interface AvailabilityRecord {
  id: number;
  doctor_id: string;
  doctor_name: string;
  available: boolean;
  recorded_at: string;
  recorded_by: string;
  actor_name: string;
}
export interface AvailabilityDirectory {
  doctors: AvailabilityDoctor[];
  accounts: DoctorAccount[];
  records: AvailabilityRecord[];
}
const base = (clinicId: string) => `/clinics/${clinicId}/doctor-availability`;
export const doctorAvailabilityApi = {
  list: (clinicId: string, signal?: AbortSignal) => clinicApi<AvailabilityDirectory>(base(clinicId), signal),
  statuses: (clinicId: string, doctorId?: string, signal?: AbortSignal) =>
    clinicApi<{ statuses: DoctorAvailability[] }>(`${base(clinicId)}/status${doctorId ? `?${new URLSearchParams({ doctor_id: doctorId })}` : ""}`, signal),
  save: (clinicId: string, doctor: DoctorAvailability, available: boolean) =>
    clinicApi<DoctorAvailability>(`${base(clinicId)}/${doctor.doctor_id}`, undefined, { available, version: doctor.version }),
  link: (clinicId: string, doctor: AvailabilityDoctor, userId: string | null) =>
    clinicApi<{ saved: true }>(`${base(clinicId)}/${doctor.doctor_id}/account`, undefined, { user_id: userId, expected_user_id: doctor.user_id }),
};
