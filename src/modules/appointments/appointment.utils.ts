import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import timezone from "dayjs/plugin/timezone";
import { clinicConfig } from "../../config/clinic.config";
import type { AppointmentStatus } from "./appointments.api";

dayjs.extend(utc);
dayjs.extend(timezone);
export const clinicTimezone = clinicConfig.locale.timezone;
export const clinicTime = (date?: string) => date ? dayjs(date).tz(clinicTimezone) : dayjs().tz(clinicTimezone);
export const statusLabels: Record<AppointmentStatus, string> = {
  scheduled: "Scheduled", confirmed: "Confirmed", checked_in: "Checked in",
  in_progress: "In consultation", completed: "Completed", cancelled: "Cancelled", no_show: "No-show",
};
export const statusColors: Record<AppointmentStatus, string> = {
  scheduled: "blue", confirmed: "cyan", checked_in: "gold",
  in_progress: "purple", completed: "green", cancelled: "default", no_show: "red",
};
export function isAppointmentStatus(status: string): status is AppointmentStatus {
  return Object.prototype.hasOwnProperty.call(statusLabels, status);
}
export const isClosed = (status: string) => ["completed", "cancelled", "no_show"].includes(status);
export function nextStatuses(status: string): AppointmentStatus[] {
  switch (status) {
    case "scheduled": return ["confirmed", "checked_in", "cancelled", "no_show"];
    case "confirmed": return ["checked_in", "cancelled", "no_show"];
    case "checked_in": return ["in_progress", "cancelled", "no_show"];
    case "in_progress": return ["completed", "cancelled"];
    case "completed": case "cancelled": case "no_show": return [];
    default: return ["scheduled", "confirmed", "cancelled"];
  }
}
