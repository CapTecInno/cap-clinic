import { useEffect, useState } from "react";
import { Alert, Avatar, Button, Card, Empty, Progress, Skeleton, Tag, Typography } from "antd";
import {
  ArrowRightOutlined, CalendarOutlined, CheckCircleOutlined, ClockCircleOutlined,
  FileTextOutlined, MedicineBoxOutlined, PlusOutlined, ReloadOutlined,
  SettingOutlined, TeamOutlined, UserAddOutlined,
} from "@ant-design/icons";
import { useNavigate } from "react-router-dom";
import dayjs from "dayjs";
import { clinicConfig } from "../../../config/clinic.config";
import { defaultModules } from "../../../config/modules.config";
import ClinicLogo from "../../../components/ClinicLogo";
import { useStaffAccess } from "../../../hooks/useStaffAccess";
import { clinicTime, clinicTimezone, isAppointmentStatus, statusColors, statusLabels } from "../../appointments/appointment.utils";
import { dashboardApi, type DashboardOverview } from "../dashboard.api";
import "./dashboard.css";
import "./overview.css";

const { Title, Text } = Typography;
const number = (value: number) => value.toLocaleString();
const initials = (name: string | null) => name?.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join("").toUpperCase() || "?";

export default function LiveDashboardPage() {
  const { profile, clinics, loading: accessLoading, error: accessError, can } = useStaffAccess();
  const navigate = useNavigate();
  const clinicId = profile?.clinic_id;
  const [clock, setClock] = useState(Date.now);
  const now = clinicTime(new Date(clock).toISOString());
  const date = now.format("YYYY-MM-DD");
  const [data, setData] = useState<(DashboardOverview & { clinicId: string }) | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setData(null); setError(null);
    if (!clinicId) { setLoading(false); return () => controller.abort(); }
    setLoading(true);
    void dashboardApi.overview(clinicId, date, clinicTimezone, controller.signal).then((result) => {
      if (!controller.signal.aborted) setData({ ...result, clinicId });
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Unable to load the clinic dashboard.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [clinicId, date, revision]);

  const current = data && data.clinicId === clinicId && data.date === date ? data : null;
  const canBook = can("appointments.create");
  const canAddPatient = can("patients.create");
  const greeting = now.hour() < 12 ? "Good morning" : now.hour() < 17 ? "Good afternoon" : "Good evening";
  const firstName = profile?.full_name.trim().split(/\s+/)[0];
  const total = current ? Object.values(current.flow).reduce((sum, value) => sum + value, 0) : 0;
  const active = current ? current.flow.scheduled + current.flow.waiting + current.flow.inConsultation : 0;
  const completedPercent = current && total ? Math.round(current.flow.completed / total * 100) : 0;
  const weeklyTotal = current?.week.reduce((sum, day) => sum + day.appointments, 0) ?? 0;
  const chartMax = Math.max(1, ...(current?.week.map((day) => day.appointments) ?? []));
  const flowRows = current ? [
    { label: "Scheduled / confirmed", value: current.flow.scheduled, color: "blue" },
    { label: "Checked in", value: current.flow.waiting, color: "amber" },
    { label: "In consultation", value: current.flow.inConsultation, color: "violet" },
    { label: "Completed", value: current.flow.completed, color: "teal" },
    { label: "Cancelled / no-show", value: current.flow.cancelled + current.flow.noShow, color: "slate" },
    ...(current.flow.other ? [{ label: "Other recorded statuses", value: current.flow.other, color: "rose" }] : []),
  ] : [];
  const stats = current ? [
    { title: "Today's appointments", value: total, caption: `${number(active)} active visits`, icon: <CalendarOutlined />, color: "blue" },
    { title: "Registered patients", value: current.patientCount, caption: "Clinic patient directory", icon: <TeamOutlined />, color: "violet" },
    { title: "Practitioners", value: current.doctorCount, caption: "Registered, not live availability", icon: <MedicineBoxOutlined />, color: "amber" },
    { title: "Completed today", value: current.flow.completed, caption: `${completedPercent}% of all booked visits`, icon: <CheckCircleOutlined />, color: "teal" },
  ] : [];
  const shortcuts = [
    { label: canAddPatient ? "Add patient" : "Patient directory", description: canAddPatient ? "Register someone new" : "Find a patient record", path: canAddPatient ? "/patients/new" : "/patients", icon: <UserAddOutlined />, color: "blue", enabled: defaultModules.patients && can("patients.view") },
    { label: canBook ? "Book a visit" : "Appointment calendar", description: canBook ? "Plan the next consultation" : "Review the clinic schedule", path: canBook ? "/appointments/new" : "/appointments", icon: <CalendarOutlined />, color: "violet", enabled: defaultModules.appointments && can("appointments.view") },
    { label: "Create invoice", description: "Bill services and record payments", path: "/billing/new", icon: <FileTextOutlined />, color: "teal", enabled: defaultModules.billing && can("billing.create") },
    { label: "Clinic settings", description: "Services and clinic definitions", path: "/settings", icon: <SettingOutlined />, color: "amber", enabled: defaultModules.settings && can("settings.view") },
    { label: "Practitioner directory", description: "Find clinic practitioners", path: "/doctors", icon: <MedicineBoxOutlined />, color: "amber", enabled: defaultModules.doctors && can("doctors.view") && profile?.role !== "administrator" },
  ].filter((item) => item.enabled);

  return <div className="dashboard-page clinic-overview">
    <header className="overview-heading">
      <div><div className="overview-eyebrow">YOUR CLINIC, AT A GLANCE</div><Title level={2}>Clinic overview</Title></div>
      <div className="overview-header-actions">
        <span className="overview-date"><CalendarOutlined /> {now.format("ddd, DD MMM YYYY")}</span>
        <Button icon={<ReloadOutlined />} loading={loading || accessLoading} disabled={!profile} onClick={() => setRevision((value) => value + 1)}>Refresh</Button>
      </div>
    </header>
    <section className="overview-welcome">
      <div className="overview-welcome-copy">
        <span className="overview-welcome-label"><span /> {clinicConfig.clinicName}</span>
        <Title level={2}>{greeting}{firstName ? `, ${firstName}` : ""}.</Title>
        <p>A little clarity for a busy day. Your appointments, patient flow and clinic essentials, together.</p>
        {profile && canBook && defaultModules.appointments && <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate("/appointments/new")}>New appointment</Button>}
      </div>
      <div className="overview-welcome-brand"><ClinicLogo className="overview-clinic-logo" /><span>{now.format("h:mm A")}</span><small>{clinicTimezone}</small></div>
    </section>
    {(accessError || error) && <Alert type="error" showIcon className="overview-alert" message={accessError || error}
      action={profile && <Button size="small" onClick={() => setRevision((value) => value + 1)}>Try again</Button>} />}
    {!accessLoading && !accessError && !profile && <Alert type="info" showIcon className="overview-alert"
      message={clinics.length > 1 ? "Select a clinic in the header to view its dashboard." : "Clinic access is required to view this dashboard."} />}
    {(accessLoading || loading) && <div className="overview-loading" aria-label="Loading clinic overview">
      {[0, 1, 2, 3].map((item) => <Card key={item}><Skeleton active title paragraph={{ rows: 1 }} /></Card>)}
    </div>}
    {current && <>
      <section className="overview-metrics" aria-label="Clinic summary">
        {stats.map((stat) => <Card key={stat.title} className="overview-metric">
          <div className="overview-metric-top"><span>{stat.title}</span><span className={`overview-icon ${stat.color}`}>{stat.icon}</span></div>
          <strong>{number(stat.value)}</strong><small>{stat.caption}</small>
        </Card>)}
      </section>
      <div className="overview-main-grid">
        <Card className="overview-panel overview-agenda">
          <div className="overview-panel-heading"><div><span className="overview-eyebrow">TODAY'S SCHEDULE</span><Title level={4}>Keep care moving</Title>
            <Text type="secondary">Earliest active visits first, including visits scheduled earlier.</Text></div>
            {defaultModules.appointments && <Button type="link" onClick={() => navigate("/appointments")}>View calendar <ArrowRightOutlined /></Button>}
          </div>
          <div className="overview-agenda-caption"><span><span className="overview-dot blue" /> {number(active)} active visits</span><span>Time / {clinicTimezone}</span></div>
          {current.schedule.length ? <div className="overview-visits">{current.schedule.map((visit) => <article className="overview-visit" key={visit.id}>
            <div className="overview-visit-time"><strong>{clinicTime(visit.appointment_date).format("h:mm")}</strong><small>{clinicTime(visit.appointment_date).format("A")}</small></div>
            <Avatar className="overview-patient-avatar" size={40}>{initials(visit.patient_name)}</Avatar>
            <div className="overview-visit-person"><strong>{visit.patient_name || "Unavailable patient"}</strong><span>{visit.patient_number || "No patient number"}<span className="overview-name-divider">/</span>{visit.doctor_name || (visit.doctor_assigned ? "Unavailable practitioner" : "Unassigned practitioner")}</span></div>
            <Tag color={isAppointmentStatus(visit.status) ? statusColors[visit.status] : "default"}>{isAppointmentStatus(visit.status) ? statusLabels[visit.status] : visit.status}</Tag>
          </article>)}</div> : <Empty className="overview-empty" image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={<><strong>{total ? "No active visits remaining" : "A fresh start for today's care"}</strong><p>{total ? "Today's recorded visits are closed or have another status." : "No appointments have been recorded for today."}</p></>}>
            {canBook && defaultModules.appointments && <Button onClick={() => navigate("/appointments/new")}>Book an appointment</Button>}
          </Empty>}
          {current.schedule.length > 0 && <div className="overview-panel-footer">Showing {current.schedule.length} of {number(active)} active visits. Manage check-in and visit status in Appointments.</div>}
        </Card>
        <Card className="overview-panel overview-flow">
          <div className="overview-panel-heading"><div><span className="overview-eyebrow">PATIENT FLOW</span><Title level={4}>Today's care journey</Title></div><ClockCircleOutlined className="overview-panel-symbol" /></div>
          <div className="overview-flow-summary">
            <Progress type="circle" width={104} strokeWidth={8} percent={completedPercent} strokeColor="#1caa96" trailColor="#eaf4f1" />
            <div><strong>{number(current.flow.completed)} of {number(total)}</strong><span>booked visits completed</span><small>Based on recorded visit statuses</small></div>
          </div>
          <div className="overview-flow-track" aria-hidden="true">{flowRows.filter((item) => item.value > 0).map((item) => <span className={item.color} key={item.label} style={{ width: `${item.value / total * 100}%` }} />)}</div>
          <div className="overview-flow-list">{flowRows.map((item) => <div key={item.label}><span><i className={`overview-dot ${item.color}`} />{item.label}</span><strong>{number(item.value)}</strong></div>)}</div>
        </Card>
        <Card className="overview-panel overview-activity">
          <div className="overview-panel-heading"><div><span className="overview-eyebrow">APPOINTMENT ACTIVITY</span><Title level={4}>The week in perspective</Title><Text type="secondary">Last 7 clinic-calendar days, including today</Text></div>
            <div className="overview-week-total"><strong>{number(weeklyTotal)}</strong><span>booked visits</span></div></div>
          <div className="overview-chart-legend"><span><i className="overview-dot blue" />All appointments</span><span><i className="overview-dot teal" />Completed</span></div>
          <div className="overview-chart" role="list" aria-label="Appointment counts for the last seven days">{current.week.map((day) => <div className={`overview-chart-day ${day.date === date ? "is-today" : ""}`} role="listitem" key={day.date}
            aria-label={`${day.date}: ${day.appointments} appointments, ${day.completed} completed`}>
            <span className="overview-chart-value">{number(day.appointments)}</span>
            <div className="overview-chart-bars" aria-hidden="true"><span className="overview-chart-booked" style={{ height: `${day.appointments / chartMax * 100}%` }} /><span className="overview-chart-completed" style={{ height: `${day.completed / chartMax * 100}%` }} /></div>
            <strong>{dayjs(day.date).format("ddd")}</strong><small>{day.date.slice(8)}</small>
          </div>)}</div>
          <div className="overview-panel-footer">{weeklyTotal ? "Counts include all recorded appointment statuses. Completed visits are also included in the appointment total." : "No appointment activity recorded in this seven-day period."}</div>
        </Card>
        <Card className="overview-panel overview-shortcuts">
          <div className="overview-panel-heading"><div><span className="overview-eyebrow">A LITTLE LESS CLICKING</span><Title level={4}>Clinic essentials</Title><Text type="secondary">The tools you need, within reach.</Text></div></div>
          <div className="overview-shortcut-list">{shortcuts.map((item) => <button key={item.path} onClick={() => navigate(item.path)}>
            <span className={`overview-icon ${item.color}`}>{item.icon}</span><span><strong>{item.label}</strong><small>{item.description}</small></span><ArrowRightOutlined />
          </button>)}</div>
          {!shortcuts.length && <Text type="secondary">No shortcuts are enabled for your role.</Text>}
        </Card>
      </div>
      <footer className="overview-footer"><span><CheckCircleOutlined /> Last refreshed {clinicTime(current.updatedAt).format("h:mm A")}. Refresh to see new changes.</span><span>{clinicConfig.clinicName} / {clinicTimezone}</span></footer>
    </>}
  </div>;
}
