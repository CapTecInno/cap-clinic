import { clinicApi as request } from "../../services/clinicApi";

export const appointmentStatuses = ["scheduled", "confirmed", "checked_in", "in_progress", "completed", "cancelled", "no_show"] as const;
export type AppointmentStatus = typeof appointmentStatuses[number];
export interface Appointment {
  id: string;
  patient_id: string;
  doctor_id: string | null;
  appointment_date: string;
  duration_minutes: number | null;
  status: string;
  reason: string | null;
  schedule_version: number;
  patient_name: string | null;
  patient_number: string | null;
  patient_phone: string | null;
  doctor_name: string | null;
}
export interface DirectoryOption { id: string; label: string; detail: string | null }
export interface AppointmentInput {
  id?: string;
  schedule_version?: number;
  patient_id: string;
  doctor_id: string;
  appointment_date: string;
  duration_minutes: number;
  status: AppointmentStatus;
  reason: string;
}

export const appointmentApi = {
  list: (clinicId: string, from: string, to: string, signal?: AbortSignal) =>
    request<{ appointments: Appointment[] }>(`/clinics/${clinicId}/appointments?${new URLSearchParams({ from, to })}`, signal),
  options: (clinicId: string, kind: "patients" | "doctors", search: string, signal?: AbortSignal) =>
    request<{ options: DirectoryOption[] }>(`/clinics/${clinicId}/appointment-options?${new URLSearchParams({ kind, search })}`, signal),
  save: (clinicId: string, body: AppointmentInput) =>
    request<{ id: string }>(`/clinics/${clinicId}/appointments`, undefined, body),
  status: (clinicId: string, appointment: Appointment, status: AppointmentStatus) =>
    request<{ id: string }>(`/clinics/${clinicId}/appointments/${appointment.id}/status`, undefined, { schedule_version: appointment.schedule_version, status }),
};
