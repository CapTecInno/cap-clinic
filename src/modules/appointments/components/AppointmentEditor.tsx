import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Col, Form, Input, InputNumber, Modal, Row, Select, Typography } from "antd";
import dayjs from "dayjs";
import {
  appointmentApi, type Appointment, type AppointmentStatus, type DirectoryOption,
} from "../appointments.api";
import { clinicTime, clinicTimezone, isAppointmentStatus, nextStatuses, statusLabels } from "../appointment.utils";
import RemoteSelect from "../../../components/RemoteSelect";
import { useStaffAccess } from "../../../hooks/useStaffAccess";
import { useDoctorAvailability } from "../../doctors/useDoctorAvailability";
import DoctorAvailabilityTag from "../../doctors/components/DoctorAvailabilityTag";
import { doctorSchedulesApi, weekdays, type DoctorSchedule } from "../../doctors/doctor-schedules.api";

interface DirectorySelectProps {
  id?: string;
  clinicId: string;
  kind: "patients" | "doctors";
  selected?: DirectoryOption;
  value?: string;
  onChange?: (value: string) => void;
}

function DirectorySelect({ id, clinicId, kind, selected, value, onChange }: DirectorySelectProps) {
  const label = (option: DirectoryOption) => `${option.label}${option.detail ? ` / ${option.detail}` : ""}`;
  const loadOptions = useCallback(async (search: string, signal: AbortSignal) => {
    const result = await appointmentApi.options(clinicId, kind, search, signal);
    return result.options.map((option) => ({ value: option.id, label: `${option.label}${option.detail ? ` / ${option.detail}` : ""}` }));
  }, [clinicId, kind]);
  return <RemoteSelect id={id} value={value} onChange={onChange} loadOptions={loadOptions}
    selected={selected ? { value: selected.id, label: label(selected) } : undefined}
    placeholder={kind === "patients" ? "Search name, patient number or phone" : "Search doctor"}
    emptyText="No matches. Add directory records in Patients or Doctors." />;
}

interface EditorValues {
  patient_id: string;
  doctor_id: string;
  date: string;
  time: string;
  duration_minutes: number;
  status: AppointmentStatus;
  reason?: string;
}
interface Props {
  clinicId: string;
  appointment: Appointment | null;
  selectedDate: string;
  onClose: () => void;
  onSaved: (date: string) => void;
}

export default function AppointmentEditor({ clinicId, appointment, selectedDate, onClose, onSaved }: Props) {
  const { can } = useStaffAccess();
  const [form] = Form.useForm<EditorValues>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const suggested = clinicTime().add(15, "minute").startOf("minute");
  const initialDate = appointment ? clinicTime(appointment.appointment_date) : selectedDate > suggested.format("YYYY-MM-DD")
    ? dayjs.tz(`${selectedDate} 09:00`, clinicTimezone) : suggested;
  const currentStatus = appointment && isAppointmentStatus(appointment.status) ? appointment.status : "scheduled";
  const statuses = appointment
    ? [...new Set([currentStatus, ...nextStatuses(appointment.status)])]
    : ["scheduled", "confirmed"] as AppointmentStatus[];
  const date = Form.useWatch("date", form);
  const time = Form.useWatch("time", form);
  const duration = Form.useWatch("duration_minutes", form);
  const doctorId: string | undefined = Form.useWatch("doctor_id", form);
  const availability = useDoctorAvailability(doctorId ? clinicId : undefined, doctorId);
  const [schedule, setSchedule] = useState<(DoctorSchedule & { clinicId: string }) | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setSchedule(null); setScheduleError(null);
    if (!doctorId) { setScheduleLoading(false); return () => controller.abort(); }
    setScheduleLoading(true);
    void doctorSchedulesApi.get(clinicId, doctorId, controller.signal).then((result) => {
      if (!controller.signal.aborted) setSchedule({ ...result, clinicId });
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setScheduleError(err instanceof Error ? err.message : "Unable to load the doctor's schedule.");
    }).finally(() => { if (!controller.signal.aborted) setScheduleLoading(false); });
    return () => controller.abort();
  }, [clinicId, doctorId]);
  const currentSchedule = schedule?.clinicId === clinicId && schedule?.doctor_id === doctorId ? schedule : null;
  const scheduledDay = date ? currentSchedule?.weekly.find((day) => day.weekday === dayjs(date).day()) : undefined;
  const end = date && time && duration ? dayjs.tz(`${date} ${time}`, clinicTimezone).add(duration, "minute") : null;

  const save = async (values: EditorValues) => {
    const entered = dayjs.tz(`${values.date} ${values.time}`, clinicTimezone);
    if (!entered.isValid() || entered.format("YYYY-MM-DD HH:mm") !== `${values.date} ${values.time}`) {
      setError("Enter a valid appointment date and time."); return;
    }
    const start = appointment && clinicTime(appointment.appointment_date).format("YYYY-MM-DD HH:mm") === `${values.date} ${values.time}`
      ? dayjs(appointment.appointment_date) : entered;
    if ((!appointment || start.toISOString() !== dayjs(appointment.appointment_date).toISOString()) && start.isBefore(dayjs())) {
      setError("Choose a future time for this booking."); return;
    }
    setSaving(true); setError(null);
    try {
      await appointmentApi.save(clinicId, {
        ...(appointment ? { id: appointment.id, schedule_version: appointment.schedule_version } : {}),
        patient_id: values.patient_id, doctor_id: values.doctor_id,
        appointment_date: start.toISOString(), duration_minutes: values.duration_minutes,
        status: values.status, reason: values.reason?.trim() || "",
      });
      if (mounted.current) onSaved(values.date);
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : "Unable to save appointment.");
    } finally { if (mounted.current) setSaving(false); }
  };

  return <Modal title={appointment ? "Manage appointment" : "New appointment"} visible
    onCancel={onClose} onOk={() => form.submit()} confirmLoading={saving} cancelButtonProps={{ disabled: saving }}
    closable={!saving} maskClosable={!saving} keyboard={!saving} okText={appointment ? "Save changes" : "Book appointment"} width={620}>
    {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 20 }} />}
    <Form form={form} layout="vertical" disabled={saving} onFinish={(values) => void save(values)}
      initialValues={{
        patient_id: appointment?.patient_id, doctor_id: appointment?.doctor_id || undefined,
        date: initialDate.format("YYYY-MM-DD"), time: initialDate.format("HH:mm"),
        duration_minutes: appointment ? appointment.duration_minutes ?? undefined : 30, status: currentStatus, reason: appointment?.reason || "",
      }}>
      <Form.Item name="patient_id" label="Patient" rules={[{ required: true, message: "Select a patient" }]}>
        <DirectorySelect clinicId={clinicId} kind="patients" selected={appointment ? {
          id: appointment.patient_id, label: appointment.patient_name || "Unavailable patient", detail: appointment.patient_number,
        } : undefined} />
      </Form.Item>
      <Form.Item name="doctor_id" label="Doctor" rules={[{ required: true, message: "Select a doctor" }]}>
        <DirectorySelect clinicId={clinicId} kind="doctors" selected={appointment?.doctor_id ? {
          id: appointment.doctor_id, label: appointment.doctor_name || "Unavailable doctor", detail: null,
        } : undefined} />
      </Form.Item>
      {doctorId && <div style={{ marginBottom: 20 }} aria-live="polite">
        <Typography.Text>Doctor's current hospital status: </Typography.Text>
        <DoctorAvailabilityTag status={availability.statuses.find((status) => status.doctor_id === doctorId)} loading={availability.loading} />
        <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
          Current presence only. New and rescheduled bookings must fit the doctor's weekly schedule.
        </Typography.Paragraph>
        {availability.error && <Alert type="error" showIcon message={availability.error} style={{ marginTop: 8 }} />}
        {scheduleError && <Alert type="error" showIcon message={scheduleError} style={{ marginTop: 8 }} />}
        {scheduleLoading && <Typography.Text type="secondary">Loading weekly schedule...</Typography.Text>}
        {currentSchedule && <>
          <Typography.Paragraph style={{ marginTop: 8, marginBottom: 0 }}>
            Weekly hours ({currentSchedule.timezone}): {currentSchedule.weekly.length
              ? currentSchedule.weekly.map((day) => `${weekdays[day.weekday]} ${day.start_time}-${day.end_time}`).join("; ")
              : "No scheduled days. New bookings are blocked."}
          </Typography.Paragraph>
          {date && <Typography.Text type={scheduledDay ? "secondary" : "warning"}>
            {scheduledDay ? `Selected day: ${scheduledDay.start_time}-${scheduledDay.end_time}. The full visit must fit.`
              : "The doctor is not scheduled on the selected day."}
          </Typography.Text>}
        </>}
      </div>}
      <Row gutter={16}>
        <Col xs={24} sm={12}><Form.Item name="date" label="Date" rules={[{ required: true, message: "Choose a date" }]}>
          <Input type="date" />
        </Form.Item></Col>
        <Col xs={24} sm={12}><Form.Item name="time" label={`Time (${clinicTimezone})`} rules={[{ required: true, message: "Choose a time" }]}>
          <Input type="time" />
        </Form.Item></Col>
        <Col xs={24} sm={12}><Form.Item name="duration_minutes" label="Duration (minutes)" rules={[{ required: true, type: "integer", min: 5, max: 480, message: "Enter 5-480 minutes" }]}>
          <InputNumber min={5} max={480} step={5} style={{ width: "100%" }} />
        </Form.Item></Col>
        <Col xs={24} sm={12}><Form.Item name="status" label="Status" rules={[{ required: true }]}>
          <Select disabled={saving || Boolean(appointment && !can("appointments.status"))} options={statuses.map((status) => ({ value: status, label: statusLabels[status] }))} />
        </Form.Item></Col>
      </Row>
      <Form.Item name="reason" label="Reason for visit" rules={[{ max: 2000, message: "Use up to 2,000 characters" }]}>
        <Input.TextArea rows={3} maxLength={2000} showCount placeholder="Consultation, follow-up, or other visit details" />
      </Form.Item>
      <div className="appointment-editor-summary">
        <Typography.Text>Ends {end?.isValid() ? end.format("DD MMM, h:mm A") : "--"}</Typography.Text>
        <Typography.Text type="secondary">Weekly doctor hours and doctor/patient overlaps are checked when saving.</Typography.Text>
      </div>
    </Form>
  </Modal>;
}
