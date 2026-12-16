import { clinicApi } from "../../services/clinicApi";

export interface DashboardOverview {
  date: string;
  patientCount: number;
  doctorCount: number;
  updatedAt: string;
  flow: {
    scheduled: number;
    waiting: number;
    inConsultation: number;
    completed: number;
    cancelled: number;
    noShow: number;
    other: number;
  };
  week: { date: string; appointments: number; completed: number }[];
  schedule: {
    id: string;
    appointment_date: string;
    status: string;
    patient_name: string | null;
    patient_number: string | null;
    doctor_name: string | null;
    doctor_assigned: boolean;
  }[];
}

export const dashboardApi = {
  overview: (clinicId: string, date: string, timezone: string, signal?: AbortSignal) =>
    clinicApi<DashboardOverview>(`/clinics/${clinicId}/dashboard?${new URLSearchParams({ date, timezone })}`, signal),
};
