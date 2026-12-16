import { useEffect, useState } from "react";
import { Alert, Button, Card, Form, Input, Modal, Select, Space, Table, Typography } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { useLocation, useNavigate } from "react-router-dom";
import { useStaffAccess, type StaffProfile } from "../../../hooks/useStaffAccess";
import { supabase } from "../../../services/supabase/client";
import { fetchAll } from "../../../services/supabase/fetchAll";

interface Patient {
  id: string;
  patient_number: string;
  full_name: string;
  date_of_birth: string | null;
  gender: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
}

interface PatientValues {
  full_name: string;
  date_of_birth?: string;
  gender?: string;
  phone?: string;
  email?: string;
  address?: string;
}

function ClinicPatients({ profile }: { profile: StaffProfile }) {
  const [form] = Form.useForm<PatientValues>();
  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Patient | null>(null);
  const [open, setOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const [numberPreview, setNumberPreview] = useState<string | null>(null);
  const [numberLoading, setNumberLoading] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const canCreate = profile.permissions.includes("patients.create");
  const canEdit = profile.permissions.includes("patients.edit");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void fetchAll<Patient>((from, to) => supabase.from("patients")
      .select("id, patient_number, full_name, date_of_birth, gender, phone, email, address", { count: "exact" })
      .eq("clinic_id", profile.clinic_id).order("full_name").order("id").range(from, to)
      .overrideTypes<Patient[], { merge: false }>())
      .then((data) => { if (active) setPatients(data); })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? `Unable to load patients: ${err.message}` : "Unable to load patients.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [profile.clinic_id, revision]);

  useEffect(() => {
    if (location.pathname === "/patients/new" && canCreate) {
      setError(null); setEditing(null); form.resetFields(); setOpen(true);
    }
  }, [canCreate, form, location.pathname]);

  useEffect(() => {
    if (!open || editing) return;
    let active = true;
    setNumberPreview(null);
    setNumberLoading(true);
    void supabase.rpc("get_patient_numbering", { p_clinic_id: profile.clinic_id })
      .single().overrideTypes<{ preview: string }, { merge: false }>()
      .then(({ data, error: resultError }) => {
        if (!active) return;
        if (resultError) setError(resultError.code === "PGRST202"
          ? "Patient numbering has not been set up in the database. Contact your administrator."
          : `Unable to load patient number: ${resultError.message}`);
        else if (!data) setError("The database did not return a patient number.");
        else setNumberPreview(data.preview);
        setNumberLoading(false);
      });
    return () => { active = false; };
  }, [open, editing, profile.clinic_id]);

  const close = () => {
    setOpen(false); setEditing(null); form.resetFields();
    if (location.pathname === "/patients/new") navigate("/patients", { replace: true });
  };
  const save = async (values: PatientValues) => {
    setSaving(true); setError(null);
    try {
      const patient = {
        full_name: values.full_name.trim(),
        date_of_birth: values.date_of_birth || null,
        gender: values.gender?.trim() || null,
        phone: values.phone?.trim() || null,
        email: values.email?.trim() || null,
        address: values.address?.trim() || null,
      };
      const result = editing
        ? await supabase.from("patients").update(patient).eq("clinic_id", profile.clinic_id).eq("id", editing.id).select("id").single()
        : await supabase.from("patients").insert({ ...patient, clinic_id: profile.clinic_id }).select("id").single();
      if (result.error) throw new Error(result.error.message);
      close(); setRevision((value) => value + 1);
    } catch (err) {
      setError(err instanceof Error ? `Unable to save patient: ${err.message}` : "Unable to save patient.");
    } finally { setSaving(false); }
  };

  return <div className="dashboard-page">
    <Space style={{ width: "100%", justifyContent: "space-between", marginBottom: 20 }}>
      <div><Typography.Title level={2}>Patients</Typography.Title><Typography.Text type="secondary">Manage patient details.</Typography.Text></div>
      {canCreate && <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate("/patients/new")}>Add Patient</Button>}
    </Space>
    {!open && error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
    <Card><Table rowKey="id" loading={loading} dataSource={patients} scroll={{ x: 700 }} columns={[
      { title: "Patient number", dataIndex: "patient_number" },
      { title: "Name", dataIndex: "full_name" },
      { title: "Date of birth", dataIndex: "date_of_birth", render: (value: string | null) => value || "—" },
      { title: "Phone", dataIndex: "phone" },
      { title: "Email", dataIndex: "email" },
      ...(canEdit ? [{ title: "Actions", key: "actions", render: (_: unknown, patient: Patient) =>
        <Button type="link" onClick={() => {
          setEditing(patient); setError(null);
          form.setFieldsValue({
            ...patient, date_of_birth: patient.date_of_birth || undefined, gender: patient.gender || undefined,
            phone: patient.phone || undefined, email: patient.email || undefined, address: patient.address || undefined,
          });
          setOpen(true);
        }}>Edit</Button> }] : []),
    ]} /></Card>
    <Modal title={editing ? "Edit Patient" : "Add Patient"} visible={open && (editing ? canEdit : canCreate)} onCancel={close} onOk={() => form.submit()} confirmLoading={saving} okButtonProps={{ disabled: !editing && (!numberPreview || numberLoading) }} destroyOnClose>
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      <Form form={form} layout="vertical" onFinish={(values) => void save(values)}>
        <Form.Item label="Patient number">
          <Input disabled value={editing ? editing.patient_number : numberPreview || ""} placeholder={numberLoading ? "Loading..." : undefined} />
        </Form.Item>
        <Form.Item name="full_name" label="Full name" rules={[{ required: true, whitespace: true, message: "Enter the patient's name" }]}><Input autoComplete="name" /></Form.Item>
        <Form.Item name="date_of_birth" label="Date of birth"><Input type="date" /></Form.Item>
        <Form.Item name="gender" label="Gender"><Select allowClear options={[
          { value: "female", label: "Female" }, { value: "male", label: "Male" },
          { value: "other", label: "Other" }, { value: "prefer_not_to_say", label: "Prefer not to say" },
        ]} /></Form.Item>
        <Form.Item name="phone" label="Phone"><Input autoComplete="tel" /></Form.Item>
        <Form.Item name="email" label="Email" rules={[{ type: "email", message: "Enter a valid email address" }]}><Input autoComplete="email" /></Form.Item>
        <Form.Item name="address" label="Address"><Input.TextArea autoComplete="street-address" /></Form.Item>
      </Form>
    </Modal>
  </div>;
}

export default function PatientsPage() {
  const { profile, loading, error } = useStaffAccess();
  if (loading) return <div>Loading clinic access...</div>;
  if (!profile) return <Alert type="error" showIcon message={error || "Select a clinic to view patients."} />;
  return <ClinicPatients key={profile.clinic_id} profile={profile} />;
}
