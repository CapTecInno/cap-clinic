import { clinicApi } from "../../services/clinicApi";

export const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
export interface WeeklyHours { weekday: number; start_time: string; end_time: string }
export interface DoctorSchedule {
  doctor_id: string;
  doctor_name: string;
  timezone: string;
  version: number;
  weekly: WeeklyHours[];
  can_edit: boolean;
}
const base = (clinicId: string, doctorId: string) => `/clinics/${clinicId}/doctors/${doctorId}/schedule`;
export const doctorSchedulesApi = {
  get: (clinicId: string, doctorId: string, signal?: AbortSignal) =>
    clinicApi<DoctorSchedule>(base(clinicId, doctorId), signal),
  save: (clinicId: string, doctorId: string, version: number, weekly: WeeklyHours[]) =>
    clinicApi<DoctorSchedule>(base(clinicId, doctorId), undefined, { version, weekly }),
};
