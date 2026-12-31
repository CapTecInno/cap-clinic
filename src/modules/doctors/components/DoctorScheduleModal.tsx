import { useEffect, useRef, useState } from "react";
import { Alert, Button, Input, Modal, Space, Switch, Table, Tag, Typography } from "antd";
import { CalendarOutlined, ClockCircleOutlined, ReloadOutlined } from "@ant-design/icons";
import { doctorSchedulesApi, weekdays, type DoctorSchedule, type WeeklyHours } from "../doctor-schedules.api";

interface ScheduleDay extends WeeklyHours { enabled: boolean }
const days = (weekly: WeeklyHours[]): ScheduleDay[] => [1, 2, 3, 4, 5, 6, 0].map((weekday) => {
  const hours = weekly.find((day) => day.weekday === weekday);
  return { weekday, enabled: Boolean(hours), start_time: hours?.start_time || "09:00", end_time: hours?.end_time || "17:00" };
});
interface Props { clinicId: string; doctor: { id: string; full_name: string }; readOnly?: boolean; onClose: () => void }

export default function DoctorScheduleModal({ clinicId, doctor, readOnly = false, onClose }: Props) {
  const [schedule, setSchedule] = useState<DoctorSchedule | null>(null);
  const [weekly, setWeekly] = useState<ScheduleDay[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [revision, setRevision] = useState(0);
  const editable = !readOnly && Boolean(schedule?.can_edit);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(null); setSuccess(false); setSchedule(null);
    void doctorSchedulesApi.get(clinicId, doctor.id, controller.signal).then((result) => {
      if (!controller.signal.aborted) { setSchedule(result); setWeekly(days(result.weekly)); }
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Unable to load the doctor's schedule.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [clinicId, doctor.id, revision]);
  const change = (weekday: number, patch: Partial<ScheduleDay>) => {
    setWeekly((current) => current.map((day) => day.weekday === weekday ? { ...day, ...patch } : day));
    setSuccess(false);
  };
  const save = async () => {
    if (readOnly || !schedule?.can_edit) {
      setError("This schedule is view only. Use More > Schedule with an administrator or linked doctor account to make changes.");
      return;
    }
    setError(null); setSuccess(false);
    const enabled = weekly.filter((day) => day.enabled);
    const invalid = enabled.find((day) => !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(day.start_time)
      || !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(day.end_time) || day.start_time >= day.end_time);
    if (invalid) { setError(`${weekdays[invalid.weekday]}: enter valid times with the end later than the start on the same day.`); return; }
    setSaving(true);
    try {
      const result = await doctorSchedulesApi.save(clinicId, doctor.id, schedule.version,
        enabled.map(({ weekday, start_time, end_time }) => ({ weekday, start_time, end_time })));
      if (mounted.current) { setSchedule(result); setWeekly(days(result.weekly)); setSuccess(true); }
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : "Unable to save the doctor's schedule.");
    } finally { if (mounted.current) setSaving(false); }
  };
  return <Modal visible className="doctor-schedule-dialog" title={<div className="doctor-schedule-title">
    <span className="doctor-schedule-icon"><CalendarOutlined /></span>
    <div><strong>{readOnly ? "Weekly availability" : "Weekly schedule"}</strong><span>{doctor.full_name}</span></div>
    {readOnly && <Tag>View only</Tag>}
  </div>} width={700} onCancel={onClose}
    closable={!saving} maskClosable={!saving} keyboard={!saving}
    footer={<Space wrap>
      <Button icon={<ReloadOutlined />} disabled={saving} loading={loading} onClick={() => setRevision((value) => value + 1)}>Reload</Button>
      <Button disabled={saving} onClick={onClose}>Close</Button>
      {editable && <Button type="primary" loading={saving} disabled={loading} onClick={() => void save()}>Save schedule</Button>}
    </Space>}>
    {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
    {success && <Alert type="success" showIcon message="Weekly schedule saved." style={{ marginBottom: 16 }} />}
    {schedule && <>
      <div className="doctor-schedule-summary">
        <Space wrap><Tag color="blue"><ClockCircleOutlined /> {schedule.timezone}</Tag>
          <Tag color={schedule.weekly.length ? "green" : "default"}>{schedule.weekly.length} scheduled day{schedule.weekly.length === 1 ? "" : "s"} / week</Tag></Space>
        <Typography.Paragraph type="secondary">These hours repeat every week. New and rescheduled appointments must fit entirely within them.
          {!readOnly && " Use one same-day time range per day. Schedule changes do not cancel existing appointments."}</Typography.Paragraph>
      </div>
      {!editable && <Alert type="info" showIcon
        message={readOnly ? "View-only schedule. Days and times cannot be changed here." : "View only. Administrators and the linked doctor can edit this schedule."}
        style={{ marginBottom: 16 }} />}
      {schedule.version === 0 && <Alert type="warning" showIcon message="No schedule configured. New bookings are blocked until weekly hours are saved." style={{ marginBottom: 16 }} />}
    </>}
    <Table<ScheduleDay> bordered rowKey="weekday" pagination={false} loading={loading} dataSource={schedule ? weekly : []} scroll={{ x: 500 }}
      columns={[
        { title: "Day", dataIndex: "weekday", render: (weekday: number) => weekdays[weekday] },
        { title: "Scheduled", key: "enabled", render: (_: unknown, day: ScheduleDay) => editable
          ? <Switch aria-label={`${weekdays[day.weekday]} scheduled`} checked={day.enabled} disabled={saving}
            onChange={(enabled) => change(day.weekday, { enabled })} />
          : <Tag color={day.enabled ? "green" : "default"}>{day.enabled ? "Available" : "Not scheduled"}</Tag> },
        { title: "From", key: "start", render: (_: unknown, day: ScheduleDay) => editable
          ? <Input type="time" step={60} aria-label={`${weekdays[day.weekday]} start time`} value={day.enabled ? day.start_time : ""}
            disabled={saving || !day.enabled} onChange={(event) => change(day.weekday, { start_time: event.target.value })} />
          : <Typography.Text type={day.enabled ? undefined : "secondary"}>{day.enabled ? day.start_time : "--"}</Typography.Text> },
        { title: "Until", key: "end", render: (_: unknown, day: ScheduleDay) => editable
          ? <Input type="time" step={60} aria-label={`${weekdays[day.weekday]} end time`} value={day.enabled ? day.end_time : ""}
            disabled={saving || !day.enabled} onChange={(event) => change(day.weekday, { end_time: event.target.value })} />
          : <Typography.Text type={day.enabled ? undefined : "secondary"}>{day.enabled ? day.end_time : "--"}</Typography.Text> },
      ]} />
  </Modal>;
}
