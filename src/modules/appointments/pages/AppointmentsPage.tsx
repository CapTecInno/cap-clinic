import { useEffect, useState } from "react";
import {
  Alert, Avatar, Button, Card, Col, Drawer, Empty, Input, Popconfirm,
  Row, Select, Skeleton, Space, Statistic, Table, Tag, Typography,
} from "antd";
import {
  ArrowLeftOutlined, ArrowRightOutlined, CalendarOutlined, CheckCircleOutlined,
  ClockCircleOutlined, MedicineBoxOutlined, PlusOutlined, ReloadOutlined, SearchOutlined, TeamOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { useLocation, useNavigate } from "react-router-dom";
import { useStaffAccess, type StaffProfile } from "../../../hooks/useStaffAccess";
import { appointmentApi, appointmentStatuses, type Appointment, type AppointmentStatus } from "../appointments.api";
import { clinicTime, clinicTimezone, isAppointmentStatus, isClosed, nextStatuses, statusColors, statusLabels } from "../appointment.utils";
import AppointmentEditor from "../components/AppointmentEditor";
import "./appointments.css";

function StatusTag({ status }: { status: string }) {
  return <Tag color={isAppointmentStatus(status) ? statusColors[status] : "default"}>
    {isAppointmentStatus(status) ? statusLabels[status] : status || "Unknown"}
  </Tag>;
}

function ClinicAppointments({ profile }: { profile: StaffProfile }) {
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [date, setDate] = useState(() => clinicTime().format("YYYY-MM-DD"));
  const [range, setRange] = useState<"day" | "week">("day");
  const [view, setView] = useState<"agenda" | "list">("agenda");
  const [query, setQuery] = useState("");
  const [doctor, setDoctor] = useState<string>();
  const [status, setStatus] = useState<string>();
  const [detail, setDetail] = useState<Appointment | null>(null);
  const [editor, setEditor] = useState<Appointment | null | undefined>(undefined);
  const [updating, setUpdating] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const navigate = useNavigate();
  const location = useLocation();
  const canCreate = profile.permissions.includes("appointments.create");
  const canEdit = profile.permissions.includes("appointments.edit");
  const canStatus = profile.permissions.includes("appointments.status");
  const selected = dayjs.tz(date, clinicTimezone).startOf("day");
  const start = range === "day" ? selected : selected.subtract((selected.day() + 6) % 7, "day");
  const from = start.toISOString();
  const to = start.add(range === "day" ? 1 : 7, "day").toISOString();
  const days = Array.from({ length: range === "day" ? 1 : 7 }, (_, index) => start.add(index, "day"));

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(null); setAppointments([]);
    void appointmentApi.list(profile.clinic_id, from, to, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setAppointments(result.appointments); })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Unable to load appointments.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [profile.clinic_id, from, to, revision]);

  useEffect(() => {
    if (location.pathname === "/appointments/new" && canCreate) {
      setDetail(null); setEditor(null); setSuccess(null);
    }
  }, [location.pathname, canCreate]);

  const filtered = appointments.filter((appointment) =>
    (!doctor || (doctor === "unassigned" ? !appointment.doctor_id : appointment.doctor_id === doctor))
    && (!status || appointment.status === status)
    && (!query.trim() || [appointment.patient_name, appointment.patient_number, appointment.patient_phone, appointment.doctor_name, appointment.reason]
      .some((value) => value?.toLowerCase().includes(query.trim().toLowerCase()))));
  const doctorOptions = [...new Map(appointments.filter((item) => item.doctor_id)
    .map((item) => [item.doctor_id, { value: item.doctor_id, label: item.doctor_name || "Unavailable doctor" }])).values()];
  const count = (statuses: string[]) => appointments.filter((item) => statuses.includes(item.status)).length;
  const stats = [
    { label: "Appointments", value: appointments.length, icon: <CalendarOutlined />, tone: "blue" },
    { label: "Confirmed", value: count(["confirmed"]), icon: <CheckCircleOutlined />, tone: "teal" },
    { label: "Waiting / in consultation", value: count(["checked_in", "in_progress"]), icon: <TeamOutlined />, tone: "amber" },
    { label: "Completed", value: count(["completed"]), icon: <MedicineBoxOutlined />, tone: "purple" },
  ];
  const upcoming = appointments.filter((item) => !isClosed(item.status) && dayjs(item.appointment_date).valueOf() >= now);
  const next = upcoming[0];
  const activeFilters = Boolean(query || doctor || status);
  const closeEditor = () => {
    setEditor(undefined);
    if (location.pathname === "/appointments/new") navigate("/appointments", { replace: true });
  };
  const openEditor = (appointment: Appointment) => { setDetail(null); setEditor(appointment); setSuccess(null); };
  const changeStatus = async (appointment: Appointment, nextStatus: AppointmentStatus) => {
    setUpdating(true); setError(null); setSuccess(null);
    try {
      await appointmentApi.status(profile.clinic_id, appointment, nextStatus);
      setDetail(null);
      setSuccess(`Appointment ${statusLabels[nextStatus].toLowerCase()}.`);
      setRevision((value) => value + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update appointment.");
    } finally { setUpdating(false); }
  };
  const statusActions = (appointment: Appointment) => nextStatuses(appointment.status).map((nextStatus) => {
    const destructive = nextStatus === "cancelled" || nextStatus === "no_show";
    const disabled = updating || (["checked_in", "in_progress", "completed", "no_show"].includes(nextStatus)
      && dayjs(appointment.appointment_date).valueOf() > now);
    const button = <Button key={nextStatus} danger={destructive} disabled={disabled}
      type={destructive ? "default" : "primary"} onClick={destructive ? undefined : () => void changeStatus(appointment, nextStatus)}>
      {nextStatus === "cancelled" ? "Cancel appointment" : nextStatus === "no_show" ? "Mark no-show" : statusLabels[nextStatus]}
    </Button>;
    return destructive ? <Popconfirm key={nextStatus} title={nextStatus === "cancelled" ? "Cancel this appointment?" : "Mark this patient as a no-show?"}
      disabled={disabled} onConfirm={() => void changeStatus(appointment, nextStatus)} okText="Confirm">{button}</Popconfirm> : button;
  });

  const appointmentCard = (appointment: Appointment) => <button key={appointment.id} type="button"
    className={`appointment-event event-${isAppointmentStatus(appointment.status) ? appointment.status : "scheduled"}`}
    onClick={() => { setError(null); setDetail(appointment); }}>
    <div className="appointment-event-top"><span className="appointment-time">{clinicTime(appointment.appointment_date).format("h:mm A")}</span>
      <StatusTag status={appointment.status} /></div>
    <strong>{appointment.patient_name || "Unavailable patient"}</strong>
    <span>{appointment.patient_number || "No patient number"} / {appointment.duration_minutes ? `${appointment.duration_minutes} min` : "Duration not set"}</span>
    <span className="appointment-event-doctor"><MedicineBoxOutlined /> {appointment.doctor_name || "Doctor not assigned"}</span>
    {appointment.reason && <span className="appointment-event-reason">{appointment.reason}</span>}
  </button>;

  return <div className="dashboard-page appointments-page">
    <div className="appointments-header">
      <div><div className="appointments-eyebrow"><span /> YOUR CLINIC, IN SYNC</div>
        <Typography.Title level={2}>Appointments</Typography.Title>
        <Typography.Text type="secondary">A clear view of every visit, from booking to check-out.</Typography.Text></div>
      <Space wrap>
        <Button icon={<ReloadOutlined />} onClick={() => { setDetail(null); setRevision((value) => value + 1); }} loading={loading}>Refresh</Button>
        {canCreate && <Button type="primary" size="large" icon={<PlusOutlined />} onClick={() => navigate("/appointments/new")}>New appointment</Button>}
      </Space>
    </div>
    {error && <Alert type="error" showIcon message={error} action={<Button size="small" onClick={() => { setDetail(null); setRevision((value) => value + 1); }}>Retry</Button>} className="appointments-alert" />}
    {success && <Alert type="success" showIcon closable message={success} onClose={() => setSuccess(null)} className="appointments-alert" />}
    <Row gutter={[16, 16]} className="appointments-stats">
      {stats.map((item) => <Col xs={12} xl={6} key={item.label}>
        <Card className="appointment-stat"><span className={`appointment-stat-icon ${item.tone}`}>{item.icon}</span>
          <Statistic title={item.label} value={loading || error ? "--" : item.value} />
          <span className="appointment-stat-caption">{range === "day" ? selected.format("DD MMM") : "Selected week"}</span>
        </Card>
      </Col>)}
    </Row>
    <div className="appointments-workspace">
      <Card className="appointment-schedule">
        <div className="appointment-toolbar">
          <div className="appointment-date-controls">
            <Button icon={<ArrowLeftOutlined />} aria-label="Previous period" onClick={() => setDate(selected.subtract(range === "day" ? 1 : 7, "day").format("YYYY-MM-DD"))} />
            <Input type="date" aria-label="Appointment date" value={date} onChange={(event) => {
              if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) setDate(event.target.value);
            }} />
            <Button icon={<ArrowRightOutlined />} aria-label="Next period" onClick={() => setDate(selected.add(range === "day" ? 1 : 7, "day").format("YYYY-MM-DD"))} />
            <Button onClick={() => setDate(clinicTime().format("YYYY-MM-DD"))}>Today</Button>
          </div>
          <div className="appointment-view-controls">
            <div className="appointment-switch" aria-label="Date range">
              <Button type={range === "day" ? "primary" : "text"} onClick={() => setRange("day")}>Day</Button>
              <Button type={range === "week" ? "primary" : "text"} onClick={() => setRange("week")}>Week</Button>
            </div>
            <div className="appointment-switch" aria-label="Schedule view">
              <Button type={view === "agenda" ? "primary" : "text"} onClick={() => setView("agenda")}>Agenda</Button>
              <Button type={view === "list" ? "primary" : "text"} onClick={() => setView("list")}>List</Button>
            </div>
          </div>
        </div>
        <div className="appointment-filters">
          <Input prefix={<SearchOutlined />} value={query} onChange={(event) => setQuery(event.target.value)} allowClear
            placeholder="Search patient, number, phone or reason" aria-label="Search appointments" />
          <Select allowClear placeholder="All doctors" value={doctor} onChange={setDoctor} aria-label="Filter by doctor"
            options={[...doctorOptions, { value: "unassigned", label: "Not assigned" }]} />
          <Select allowClear placeholder="All statuses" value={status} onChange={setStatus} aria-label="Filter by status"
            options={[...appointmentStatuses.map((value) => ({ value, label: statusLabels[value] })),
              ...[...new Set(appointments.map((item) => item.status))].filter((value) => !isAppointmentStatus(value)).map((value) => ({ value, label: value || "Unknown" }))]} />
          {activeFilters && <Button type="link" onClick={() => { setQuery(""); setDoctor(undefined); setStatus(undefined); }}>Clear</Button>}
        </div>
        <div className="appointment-schedule-heading">
          <div><Typography.Title level={4}>{range === "day" ? selected.format("dddd, DD MMMM") : `${start.format("DD MMM")} - ${start.add(6, "day").format("DD MMM YYYY")}`}</Typography.Title>
            <Typography.Text type="secondary">{loading ? "Loading schedule..." : error ? "Schedule unavailable" : `${filtered.length} visit${filtered.length === 1 ? "" : "s"}`} / {clinicTimezone}</Typography.Text></div>
          <Tag className="appointment-timezone"><ClockCircleOutlined /> Clinic time</Tag>
        </div>
        {loading ? <Skeleton active paragraph={{ rows: 7 }} /> : error ? <Empty description="The schedule could not be loaded." /> : view === "list" ?
          <Table bordered rowKey="id" dataSource={filtered} scroll={{ x: 850 }} pagination={{ pageSize: 10, showSizeChanger: false }} columns={[
            { title: "Time", dataIndex: "appointment_date", render: (value: string, item: Appointment) => <div><strong>{clinicTime(value).format("h:mm A")}</strong><div className="appointment-muted">{clinicTime(value).format("DD MMM")} / {item.duration_minutes ? `${item.duration_minutes} min` : "Duration not set"}</div></div> },
            { title: "Patient", dataIndex: "patient_name", render: (value: string | null, item: Appointment) => <Button type="link" className="appointment-patient-link" onClick={() => setDetail(item)}>{value || "Unavailable patient"}<small>{item.patient_number}</small></Button> },
            { title: "Doctor", dataIndex: "doctor_name", render: (value: string | null) => value || "Not assigned" },
            { title: "Status", dataIndex: "status", render: (value: string) => <StatusTag status={value} /> },
            { title: "Reason", dataIndex: "reason", ellipsis: true },
            { title: "", key: "actions", render: (_: unknown, item: Appointment) => <Button onClick={() => setDetail(item)}>Details</Button> },
          ]} locale={{ emptyText: <Empty description={activeFilters ? "No appointments match your filters." : "No appointments yet."} /> }} />
          : <div className={`appointment-agenda ${range === "week" ? "appointment-week" : ""}`}>
            {days.map((day) => {
              const items = filtered.filter((item) => clinicTime(item.appointment_date).format("YYYY-MM-DD") === day.format("YYYY-MM-DD"));
              return <section key={day.format("YYYY-MM-DD")} className={`appointment-day ${day.format("YYYY-MM-DD") === clinicTime().format("YYYY-MM-DD") ? "is-today" : ""}`}>
                {range === "week" && <div className="appointment-day-label"><span>{day.format("ddd")}</span><strong>{day.format("DD")}</strong><small>{items.length} visits</small></div>}
                <div className="appointment-day-events">
                  {items.length ? items.map(appointmentCard) : <div className="appointment-empty">
                    <CalendarOutlined /><strong>{activeFilters ? "No matching visits" : "Your schedule is clear"}</strong>
                    <span>{activeFilters ? "Try changing the filters." : "Book a visit to get started."}</span>
                    {canCreate && !activeFilters && <Button type="link" icon={<PlusOutlined />} onClick={() => { setDate(day.format("YYYY-MM-DD")); navigate("/appointments/new"); }}>Book appointment</Button>}
                  </div>}
                </div>
              </section>;
            })}
          </div>}
      </Card>
      <aside className="appointment-sidebar">
        <Card className="appointment-next">
          <div className="appointments-eyebrow">UP NEXT IN THIS PERIOD</div>
          {loading ? <Skeleton active paragraph={{ rows: 2 }} /> : !error && next ? <>
            <div className="appointment-next-time">{clinicTime(next.appointment_date).format("h:mm")} <small>{clinicTime(next.appointment_date).format("A")}</small></div>
            <Typography.Text>{clinicTime(next.appointment_date).format("ddd, DD MMM")}</Typography.Text>
            <div className="appointment-next-patient"><Avatar icon={<TeamOutlined />} /><div><strong>{next.patient_name || "Unavailable patient"}</strong><small>{next.patient_number}</small></div></div>
            <Typography.Paragraph>{next.doctor_name || "Doctor not assigned"}</Typography.Paragraph>
            <Button block onClick={() => setDetail(next)}>View appointment <ArrowRightOutlined /></Button>
          </> : <div className="appointment-sidebar-empty"><CheckCircleOutlined /><p>{error ? "Schedule unavailable" : "No upcoming visits in this period"}</p></div>}
        </Card>
        <Card title="Patient flow" className="appointment-flow">
          {[{ label: "Scheduled", statuses: ["scheduled"], tone: "blue" }, { label: "Checked in", statuses: ["checked_in"], tone: "amber" },
            { label: "In consultation", statuses: ["in_progress"], tone: "purple" }, { label: "Completed", statuses: ["completed"], tone: "teal" },
            { label: "Cancelled / no-show", statuses: ["cancelled", "no_show"], tone: "muted" }].map((item) =>
            <div key={item.label} className="appointment-flow-row"><span><i className={`flow-dot ${item.tone}`} />{item.label}</span><strong>{loading || error ? "--" : count(item.statuses)}</strong></div>)}
        </Card>
        <div className="appointment-sidebar-note"><ClockCircleOutlined /><span>All times follow your clinic timezone.<br />{clinicTimezone}</span></div>
      </aside>
    </div>
    <Drawer visible={Boolean(detail)} width={440} className="appointment-details" title="Appointment details" onClose={() => { if (!updating) setDetail(null); }} destroyOnClose>
      {detail && <>
        <StatusTag status={detail.status} />
        <Typography.Title level={3}>{detail.patient_name || "Unavailable patient"}</Typography.Title>
        <Typography.Paragraph type="secondary">{detail.patient_number || "No patient number"}</Typography.Paragraph>
        <div className="appointment-detail-grid">
          <span>Date and time</span><strong>{clinicTime(detail.appointment_date).format("ddd, DD MMM YYYY")}<br />{clinicTime(detail.appointment_date).format("h:mm A")} ({clinicTimezone})</strong>
          <span>Duration</span><strong>{detail.duration_minutes ? `${detail.duration_minutes} minutes / ends ${clinicTime(detail.appointment_date).add(detail.duration_minutes, "minute").format("h:mm A")}` : "Not set"}</strong>
          <span>Doctor</span><strong>{detail.doctor_name || "Not assigned"}</strong>
          <span>Phone</span><strong>{detail.patient_phone || "Not provided"}</strong>
          <span>Reason for visit</span><p>{detail.reason || "Not provided"}</p>
        </div>
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        {(canEdit || canStatus) && !isClosed(detail.status) && <>
          {canEdit && <Button block icon={<CalendarOutlined />} disabled={updating} onClick={() => openEditor(detail)}>Edit / reschedule</Button>}
          {canStatus && <><Typography.Title level={5}>Visit actions</Typography.Title>
          <Space wrap>{statusActions(detail)}</Space>
          {dayjs(detail.appointment_date).valueOf() > now && <Typography.Paragraph className="appointment-muted" style={{ marginTop: 16 }}>Check-in and no-show actions become available at the appointment time.</Typography.Paragraph>}</>}
        </>}
        {isClosed(detail.status) && <Typography.Paragraph type="secondary">This visit is closed. Create a new appointment for a follow-up.</Typography.Paragraph>}
      </>}
    </Drawer>
    {editor !== undefined && (editor ? canEdit : canCreate) && <AppointmentEditor clinicId={profile.clinic_id} appointment={editor} selectedDate={date} onClose={closeEditor}
      onSaved={(savedDate) => {
        closeEditor(); setDate(savedDate); setError(null); setSuccess(editor ? "Appointment updated." : "Appointment booked.");
        setRevision((value) => value + 1);
      }} />}
  </div>;
}

export default function AppointmentsPage() {
  const { profile, loading, error } = useStaffAccess();
  if (loading) return <div>Loading clinic access...</div>;
  if (!profile) return <Alert type="error" showIcon message={error || "Select a clinic to view appointments."} />;
  return <ClinicAppointments key={profile.clinic_id} profile={profile} />;
}
