import { useEffect, useState } from "react";
import { Alert, Button, Card, Empty, Grid, Result, Select, Skeleton, Space, Switch, Table, Tag, Typography } from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import { useStaffAccess, type StaffProfile } from "../../../hooks/useStaffAccess";
import { clinicTime, clinicTimezone } from "../../appointments/appointment.utils";
import { doctorAvailabilityApi, type AvailabilityDirectory, type AvailabilityDoctor } from "../doctor-availability.api";
import DoctorAvailabilityTag from "../components/DoctorAvailabilityTag";
import "../doctors.css";

function ClinicDoctorAvailability({ profile }: { profile: StaffProfile }) {
  const administrator = profile.role === "administrator";
  const screens = Grid.useBreakpoint();
  const compactLayout = !screens.lg;
  const [data, setData] = useState<AvailabilityDirectory | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    if (saving) return () => controller.abort();
    setLoading(true); setError(null);
    void doctorAvailabilityApi.list(profile.clinic_id, controller.signal).then((result) => {
      if (!controller.signal.aborted) setData(result);
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) {
        setData(null);
        setError(err instanceof Error ? err.message : "Unable to load doctor availability.");
      }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [profile.clinic_id, revision, saving]);
  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1);
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, []);

  const record = async (doctor: AvailabilityDoctor, available: boolean) => {
    setSaving(true); setSaveError(null);
    try {
      await doctorAvailabilityApi.save(profile.clinic_id, doctor, available);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Unable to record doctor availability.");
    } finally { setSaving(false); }
  };
  const link = async (doctor: AvailabilityDoctor, userId: string | null) => {
    setSaving(true); setSaveError(null);
    try {
      await doctorAvailabilityApi.link(profile.clinic_id, doctor, userId);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Unable to link the doctor account.");
    } finally { setSaving(false); }
  };
  const accountSelect = (doctor: AvailabilityDoctor) => <Select<string>
    aria-label={`Login account for ${doctor.full_name}`}
    className="doctor-availability-account-select"
    showSearch
    allowClear
    optionFilterProp="label"
    placeholder="Link doctor account"
    value={doctor.user_id || undefined}
    disabled={saving || loading || doctor.available}
    options={data?.accounts.map((account) => ({
      value: account.user_id,
      label: `${account.full_name} / ${account.email}`,
      disabled: data.doctors.some((other) => other.doctor_id !== doctor.doctor_id && other.user_id === account.user_id),
    }))}
    onChange={(value: string | undefined) => void link(doctor, value || null)}
  />;
  const availabilitySwitch = (doctor: AvailabilityDoctor) => <Switch
    checked={doctor.available}
    checkedChildren="Available"
    unCheckedChildren="Not available"
    aria-label={`Record availability for ${doctor.full_name}`}
    disabled={saving || loading}
    onChange={(available) => void record(doctor, available)}
  />;

  return <div className="dashboard-page doctor-availability-page">
    <div className="doctor-availability-header">
      <div className="doctor-availability-heading">
        <Typography.Title level={2}>Doctor Availability</Typography.Title>
        <Typography.Text type="secondary">Toggle on when arriving at the hospital and off when leaving. Status stays recorded until changed.</Typography.Text>
      </div>
      <Button className="doctor-availability-refresh" icon={<ReloadOutlined />} loading={loading} disabled={saving} onClick={() => setRevision((value) => value + 1)}>Refresh</Button>
    </div>
    {(error || saveError) && <Alert type="error" showIcon message={error || saveError} style={{ marginBottom: 16 }} />}
    {administrator && <Alert type="info" showIcon style={{ marginBottom: 16 }}
      message="Link each doctor to their doctor login account to enable self-updates. Mark them not available before changing a link." />}
    {!administrator && data && !data.doctors.length && <Alert type="info" showIcon style={{ marginBottom: 16 }}
      message="Your account is not linked to a doctor directory record. Ask a clinic administrator to link it on this screen." />}
    <Card className="doctor-availability-doctors-card" title="Current doctor status" style={{ marginBottom: 20 }}>
      {compactLayout ? <div className="doctor-availability-doctor-list">
        {loading && !data ? <Skeleton active paragraph={{ rows: 3 }} /> : data?.doctors.length
          ? data.doctors.map((doctor) => <article className="doctor-availability-doctor" key={doctor.doctor_id}>
            <div className="doctor-availability-doctor-heading">
              <div className="doctor-availability-doctor-name">
                <Typography.Text strong>{doctor.full_name}</Typography.Text>
                <Typography.Text type="secondary">{doctor.specialization || "Specialization not listed"}</Typography.Text>
              </div>
              <DoctorAvailabilityTag status={doctor} />
            </div>
            {administrator && <div className="doctor-availability-account">
              <Typography.Text type="secondary">Doctor login account</Typography.Text>
              {accountSelect(doctor)}
            </div>}
            <div className="doctor-availability-doctor-footer">
              <div>
                <Typography.Text type="secondary">Last recorded</Typography.Text>
                <Typography.Text>{doctor.recorded_at ? clinicTime(doctor.recorded_at).format("DD MMM, h:mm A") : "No arrival recorded"}</Typography.Text>
              </div>
              <Button
                className="doctor-availability-mobile-toggle"
                type={doctor.available ? "default" : "primary"}
                disabled={saving || loading}
                aria-label={`Mark ${doctor.full_name} ${doctor.available ? "not available" : "available"}`}
                onClick={() => void record(doctor, !doctor.available)}
              >
                {doctor.available ? "Mark unavailable" : "Mark available"}
              </Button>
            </div>
          </article>)
          : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No doctors found." />}
      </div> : <Table<AvailabilityDoctor> bordered rowKey="doctor_id" dataSource={data?.doctors || []} loading={loading}
        scroll={{ x: administrator ? 1000 : 650 }} columns={[
          { title: "Doctor", dataIndex: "full_name" },
          { title: "Specialization", dataIndex: "specialization" },
          ...(administrator ? [{
            title: "Doctor login account", key: "account", render: (_: unknown, doctor: AvailabilityDoctor) =>
              <div style={{ minWidth: 240 }}>{accountSelect(doctor)}</div>,
          }] : []),
          { title: "Available now", key: "available", render: (_: unknown, doctor: AvailabilityDoctor) =>
            <Space><DoctorAvailabilityTag status={doctor} />{availabilitySwitch(doctor)}</Space> },
          { title: `Last recorded (${clinicTimezone})`, dataIndex: "recorded_at",
            render: (value: string | null) => value ? clinicTime(value).format("DD MMM YYYY, h:mm:ss A") : "No arrival recorded" },
        ]} />}
    </Card>
    <Card className="doctor-availability-records-card" title="Recent arrival and departure records">
      <Typography.Paragraph type="secondary">Latest 100 records. Times shown in {clinicTimezone}.</Typography.Paragraph>
      {compactLayout ? <div className="doctor-availability-record-list">
        {loading && !data ? <Skeleton active paragraph={{ rows: 3 }} /> : data?.records.length
          ? data.records.map((entry) => <article className="doctor-availability-record" key={entry.id}>
            <div className="doctor-availability-record-heading">
              <Typography.Text strong>{entry.doctor_name}</Typography.Text>
              <Tag color={entry.available ? "green" : "default"}>{entry.available ? "Arrived" : "Left"}</Tag>
            </div>
            <div className="doctor-availability-record-details">
              <span>{clinicTime(entry.recorded_at).format("DD MMM YYYY, h:mm A")}</span>
              <span>Recorded by {entry.actor_name}</span>
            </div>
          </article>)
          : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No arrival or departure records yet." />}
      </div> : <Table bordered rowKey="id" dataSource={data?.records || []} loading={loading} scroll={{ x: 650 }} columns={[
        { title: "Doctor", dataIndex: "doctor_name" },
        { title: "Status", dataIndex: "available", render: (available: boolean) => available ? "Arrived / Available" : "Left / Not available" },
        { title: "Recorded at", dataIndex: "recorded_at", render: (value: string) => clinicTime(value).format("DD MMM YYYY, h:mm:ss A") },
        { title: "Recorded by", dataIndex: "actor_name" },
      ]} />}
    </Card>
  </div>;
}

export default function DoctorAvailabilityPage() {
  const { profile, loading, error } = useStaffAccess();
  if (loading) return <div>Checking clinic access...</div>;
  if (!profile) return <Alert type="error" showIcon message={error || "Select a clinic to record doctor availability."} />;
  if (profile.role !== "administrator" && profile.role !== "doctor") {
    return <Result status="403" title="Access restricted" subTitle="Only administrators and doctors can use this screen." />;
  }
  return <ClinicDoctorAvailability key={`${profile.clinic_id}:${profile.user_id}:${profile.role}`} profile={profile} />;
}
