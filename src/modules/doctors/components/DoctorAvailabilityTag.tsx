import { Tag } from "antd";
import { clinicTime } from "../../appointments/appointment.utils";
import type { DoctorAvailability } from "../doctor-availability.api";

export default function DoctorAvailabilityTag({ status, loading }: { status?: DoctorAvailability; loading?: boolean }) {
  if (!status) return <Tag>{loading ? "Checking availability..." : "Availability unknown"}</Tag>;
  return <Tag color={status.available ? "green" : "default"}
    title={status.recorded_at ? `Recorded ${clinicTime(status.recorded_at).format("DD MMM YYYY, h:mm:ss A")}` : "No arrival recorded"}>
    {status.available ? "Available now" : "Not available"}
  </Tag>;
}
