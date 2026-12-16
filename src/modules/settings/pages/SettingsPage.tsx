import { useEffect, useState } from "react";
import { Alert, Button, Card, Col, Form, Input, Row, Tag, Typography } from "antd";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { clinicConfig } from "../../../config/clinic.config";
import { useStaffAccess, type StaffProfile } from "../../../hooks/useStaffAccess";
import { supabase } from "../../../services/supabase/client";
import ServicesSettings from "./ServicesSettings";
import PatientNumberSettings from "./PatientNumberSettings";
import ClinicLogo from "../../../components/ClinicLogo";
import AccessSettings from "./AccessSettings";
import RoleSettings from "./RoleSettings";

interface ClinicDetails {
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
}
interface ClinicValues {
  name: string;
  email?: string;
  phone?: string;
  address?: string;
}

function ClinicSettings({ profile, updateClinicName }: {
  profile: StaffProfile;
  updateClinicName: (id: string, name: string) => void;
}) {
  const navigate = useNavigate();
  const [form] = Form.useForm<ClinicValues>();
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoaded(false);
    setError(null);
    const load = async () => {
      try {
        const result = await supabase.from("clinics").select("name, email, phone, address")
          .eq("id", profile.clinic_id).single().overrideTypes<ClinicDetails, { merge: false }>();
        if (result.error) throw new Error(result.error.message);
        if (active) {
          form.setFieldsValue({
            name: result.data.name, email: result.data.email || undefined,
            phone: result.data.phone || undefined, address: result.data.address || undefined,
          });
          setLoaded(true);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? `Unable to load clinic details: ${err.message}` : "Unable to load clinic details.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [form, profile.clinic_id]);

  const save = async (values: ClinicValues) => {
    setSaving(true);
    setError(null);
    setSuccess(false);
    try {
      const result = await supabase.from("clinics").update({
        name: values.name.trim(),
        email: values.email?.trim() || null,
        phone: values.phone?.trim() || null,
        address: values.address?.trim() || null,
      }).eq("id", profile.clinic_id).select("name").single()
        .overrideTypes<{ name: string }, { merge: false }>();
      if (result.error) throw new Error(result.error.message);
      updateClinicName(profile.clinic_id, result.data.name);
      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? `Unable to save clinic details: ${err.message}` : "Unable to save clinic details.");
    } finally {
      setSaving(false);
    }
  };

  return <div className="dashboard-page">
    <Button type="link" onClick={() => navigate("/settings")} style={{ paddingLeft: 0 }}>← Settings</Button>
    <Typography.Title level={2}>Clinic details</Typography.Title>
    {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
    {success && <Alert type="success" showIcon message="Clinic details saved." style={{ marginBottom: 16 }} />}
    <Card title="Clinic details" loading={loading} style={{ marginBottom: 16 }}>
      {loaded && <Form form={form} layout="vertical" disabled={saving} onFinish={(values) => void save(values)}>
        <Form.Item name="name" label="Registered clinic name" extra="Used to identify the clinic in clinic selection. Display branding is configured in the application."
          rules={[{ required: true, whitespace: true, message: "Enter the clinic name" }]}><Input /></Form.Item>
        <Form.Item name="email" label="Email" rules={[{ type: "email", message: "Enter a valid email address" }]}><Input type="email" /></Form.Item>
        <Form.Item name="phone" label="Phone"><Input type="tel" /></Form.Item>
        <Form.Item name="address" label="Address"><Input.TextArea /></Form.Item>
        <Button type="primary" htmlType="submit" loading={saving}>Save clinic details</Button>
      </Form>}
    </Card>
    <Card title="Current application configuration">
      <ClinicLogo />
      <Typography.Paragraph>Display name: {clinicConfig.clinicName}</Typography.Paragraph>
      <Typography.Paragraph>Timezone: {clinicConfig.locale.timezone}</Typography.Paragraph>
      <Typography.Paragraph>Currency: {clinicConfig.locale.currency}</Typography.Paragraph>
      <Typography.Text type="secondary">The display name, logo, timezone and currency are configured in src/config/clinic.config.ts and are not editable here. Display branding also applies to invoice reprints.</Typography.Text>
    </Card>
  </div>;
}

function SettingsDirectory() {
  const navigate = useNavigate();
  const { accessSetupRequired } = useStaffAccess();
  const sections = [
    { title: "Clinic definitions", items: [
      { name: "Clinic details", description: "Update the registered clinic name and contact details. Display branding comes from application configuration.", path: "/settings/clinic" },
      { name: "Patient number definitions", description: "Configure the prefix and number of digits for patient numbers.", path: "/settings/patient-numbers" },
      { name: "Service definitions", description: "Manage active services and the catalogue prices used for new invoices.", path: "/settings/services" },
    ] },
    { title: "Staff and access definitions", items: [
      { name: "System permission grants", description: "Configure screen, create, edit and workflow permissions for Doctor and Receptionist roles.", path: "/settings/permissions" },
      { name: "Role management", description: "Create and edit custom clinic roles, define their permissions, and assign them to staff.", path: "/settings/roles" },
      { name: "Staff access", description: "Invite staff by email and assign their clinic role. Administrators only.", path: "/settings/staff" },
    ] },
    { title: "Doctor and billing definitions", items: [
      { name: "Doctor service rates", description: "Set a different service fee for each doctor." },
      { name: "Invoice bill details", description: "Configure clinic contact, invoice number, date, patient, items, total and payment status." },
      { name: "Payment settings", description: "Configure payment methods and payment tracking." },
    ] },
    { title: "Clinic operations", items: [
      { name: "Appointment settings", description: "Configure scheduling and appointment durations." },
      { name: "Timezone, currency and modules", description: "Configure the clinic's timezone, currency and enabled modules." },
    ] },
  ];

  return <div className="dashboard-page">
    <Typography.Title level={2}>Settings</Typography.Title>
    {accessSetupRequired && <Alert type="info" showIcon style={{ marginBottom: 16 }}
      message="Your existing administrator access is active."
      description="Apply existing_clinic_access.sql to enable staff invitations and configurable role permissions. Your owner membership has not been removed." />}
    <Card>
      {sections.map((section) => <div key={section.title} style={{ marginBottom: 24 }}>
        <Typography.Title level={4} style={{ color: "#1677ff" }}>{section.title}</Typography.Title>
        <Row gutter={[32, 16]}>
          {section.items.map((item) => <Col key={item.name} xs={24} md={12}>
            {"path" in item && item.path
              ? <Button type="link" onClick={() => navigate(item.path)} style={{ padding: 0, height: "auto" }}>{item.name}</Button>
              : <><Typography.Text>{item.name}</Typography.Text> <Tag>Not available</Tag></>}
            <div style={{ borderTop: "1px solid #f0f0f0", marginTop: 6, paddingTop: 8 }}>
              <Typography.Text type="secondary">{item.description}</Typography.Text>
            </div>
          </Col>)}
        </Row>
      </div>)}
    </Card>
  </div>;
}

export default function SettingsPage() {
  const { profile, loading, error, updateClinicName } = useStaffAccess();
  const { pathname } = useLocation();
  if (loading) return <div>Loading clinic access...</div>;
  if (!profile) return <Alert type="error" showIcon message={error || "Select a clinic to view settings."} />;
  if (profile.role !== "administrator") return <Alert type="error" showIcon message="Only administrators can manage settings." />;
  if (pathname === "/settings" || pathname === "/settings/") return <SettingsDirectory />;
  if (pathname === "/settings/clinic") return <ClinicSettings key={profile.clinic_id} profile={profile} updateClinicName={updateClinicName} />;
  if (pathname === "/settings/services") return <ServicesSettings key={profile.clinic_id} profile={profile} />;
  if (pathname === "/settings/patient-numbers") return <PatientNumberSettings key={profile.clinic_id} profile={profile} />;
  if (pathname === "/settings/roles") return <RoleSettings key={profile.clinic_id} clinicId={profile.clinic_id} />;
  if (pathname === "/settings/permissions" || pathname === "/settings/staff") return <AccessSettings key={`${profile.clinic_id}:${pathname}`} clinicId={profile.clinic_id} mode={pathname.endsWith("/staff") ? "staff" : "permissions"} />;
  return <Navigate to="/settings" replace />;
}
