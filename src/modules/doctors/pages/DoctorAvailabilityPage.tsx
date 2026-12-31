import { useEffect, useState } from "react";
import { Alert, Button, Card, Result, Select, Space, Switch, Table, Typography } from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import { useStaffAccess, type StaffProfile } from "../../../hooks/useStaffAccess";
import { clinicTime, clinicTimezone } from "../../appointments/appointment.utils";
import { doctorAvailabilityApi, type AvailabilityDirectory, type AvailabilityDoctor } from "../doctor-availability.api";
import DoctorAvailabilityTag from "../components/DoctorAvailabilityTag";

function ClinicDoctorAvailability({ profile }: { profile: StaffProfile }) {
  const administrator = profile.role === "administrator";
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

  return <div className="dashboard-page">
    <Space style={{ width: "100%", justifyContent: "space-between", marginBottom: 20 }}>
      <div><Typography.Title level={2}>Doctor Availability</Typography.Title>
        <Typography.Text type="secondary">Toggle on when arriving at the hospital and off when leaving. Status stays recorded until changed.</Typography.Text></div>
      <Button icon={<ReloadOutlined />} loading={loading} disabled={saving} onClick={() => setRevision((value) => value + 1)}>Refresh</Button>
    </Space>
    {(error || saveError) && <Alert type="error" showIcon message={error || saveError} style={{ marginBottom: 16 }} />}
    {administrator && <Alert type="info" showIcon style={{ marginBottom: 16 }}
      message="Link each doctor to their doctor login account to enable self-updates. Mark them not available before changing a link." />}
    {!administrator && data && !data.doctors.length && <Alert type="info" showIcon style={{ marginBottom: 16 }}
      message="Your account is not linked to a doctor directory record. Ask a clinic administrator to link it on this screen." />}
    <Card style={{ marginBottom: 20 }}><Table<AvailabilityDoctor> bordered rowKey="doctor_id" dataSource={data?.doctors || []} loading={loading}
      scroll={{ x: administrator ? 1000 : 650 }} columns={[
        { title: "Doctor", dataIndex: "full_name" },
        { title: "Specialization", dataIndex: "specialization" },
        ...(administrator ? [{
          title: "Doctor login account", key: "account", render: (_: unknown, doctor: AvailabilityDoctor) =>
            <Select<string> aria-label={`Login account for ${doctor.full_name}`} showSearch allowClear optionFilterProp="label"
              placeholder="Link doctor account" value={doctor.user_id || undefined} style={{ minWidth: 240 }}
              disabled={saving || loading || doctor.available}
              options={data?.accounts.map((account) => ({
                value: account.user_id, label: `${account.full_name} / ${account.email}`,
                disabled: data.doctors.some((other) => other.doctor_id !== doctor.doctor_id && other.user_id === account.user_id),
              }))}
              onChange={(value: string | undefined) => void link(doctor, value || null)} />,
        }] : []),
        { title: "Available now", key: "available", render: (_: unknown, doctor: AvailabilityDoctor) =>
          <Space><DoctorAvailabilityTag status={doctor} />
            <Switch checked={doctor.available} checkedChildren="Available" unCheckedChildren="Not available"
              aria-label={`Record availability for ${doctor.full_name}`} disabled={saving || loading}
              onChange={(available) => void record(doctor, available)} /></Space> },
        { title: `Last recorded (${clinicTimezone})`, dataIndex: "recorded_at",
          render: (value: string | null) => value ? clinicTime(value).format("DD MMM YYYY, h:mm:ss A") : "No arrival recorded" },
      ]} /></Card>
    <Card title="Recent arrival and departure records">
      <Typography.Paragraph type="secondary">Latest 100 records. Times shown in {clinicTimezone}.</Typography.Paragraph>
      <Table bordered rowKey="id" dataSource={data?.records || []} loading={loading} scroll={{ x: 650 }} columns={[
        { title: "Doctor", dataIndex: "doctor_name" },
        { title: "Status", dataIndex: "available", render: (available: boolean) => available ? "Arrived / Available" : "Left / Not available" },
        { title: "Recorded at", dataIndex: "recorded_at", render: (value: string) => clinicTime(value).format("DD MMM YYYY, h:mm:ss A") },
        { title: "Recorded by", dataIndex: "actor_name" },
      ]} />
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
