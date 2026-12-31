import { useEffect, useState } from "react";
import { Alert, Button, Card, Dropdown, Empty, Form, Input, Modal, Space, Table, Typography } from "antd";
import { CalendarOutlined, DownOutlined, EditOutlined, EllipsisOutlined, EyeOutlined, PlusOutlined } from "@ant-design/icons";
import { useLocation, useNavigate } from "react-router-dom";
import { useStaffAccess, type StaffProfile } from "../../../hooks/useStaffAccess";
import { supabase } from "../../../services/supabase/client";
import { fetchAll } from "../../../services/supabase/fetchAll";
import { useDoctorAvailability } from "../useDoctorAvailability";
import DoctorAvailabilityTag from "../components/DoctorAvailabilityTag";
import DoctorScheduleModal from "../components/DoctorScheduleModal";
import DirectorySearch from "../../../components/DirectorySearch";
import { matchesDirectorySearch } from "../../../utils/directorySearch";
import "../doctors.css";

interface Doctor {
  id: string;
  full_name: string;
  specialization: string | null;
  registration_number: string | null;
  phone: string | null;
  email: string | null;
}
interface DoctorValues {
  full_name: string;
  specialization: string;
  registration_number: string;
  phone: string;
  email: string;
}

const searchCriteria = [
  { value: "full_name", label: "Name" },
  { value: "specialization", label: "Specialization" },
  { value: "registration_number", label: "Registration number" },
  { value: "phone", label: "Phone" },
  { value: "email", label: "Email" },
] as const;
type SearchField = typeof searchCriteria[number]["value"];

function ClinicDoctors({ profile }: { profile: StaffProfile }) {
  const [form] = Form.useForm<DoctorValues>();
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Doctor | null>(null);
  const [scheduleDialog, setScheduleDialog] = useState<{ doctor: Doctor; readOnly: boolean } | null>(null);
  const [open, setOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState("");
  const [searchField, setSearchField] = useState<SearchField | "all">("all");
  const [page, setPage] = useState(1);
  const navigate = useNavigate();
  const location = useLocation();
  const canCreate = profile.permissions.includes("doctors.create");
  const canEdit = profile.permissions.includes("doctors.edit");
  const availability = useDoctorAvailability(profile.clinic_id);
  const statuses = new Map(availability.statuses.map((status) => [status.doctor_id, status]));
  const filtered = doctors.filter((doctor) => matchesDirectorySearch(query,
    searchField === "all" ? searchCriteria.map(({ value }) => doctor[value]) : [doctor[searchField]],
    searchField === "all" || searchField === "phone" ? doctor.phone : undefined));
  const clearSearch = () => { setQuery(""); setSearchField("all"); setPage(1); };

  useEffect(() => {
    let active = true;
    setLoading(true); setError(null);
    void fetchAll<Doctor>((from, to) => supabase.from("doctors")
      .select("id, full_name, specialization, registration_number, phone, email", { count: "exact" })
      .eq("clinic_id", profile.clinic_id).order("full_name").order("id").range(from, to)
      .overrideTypes<Doctor[], { merge: false }>())
      .then((data) => { if (active) setDoctors(data); })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? `Unable to load doctors: ${err.message}` : "Unable to load doctors.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [profile.clinic_id, revision]);

  useEffect(() => {
    if (location.pathname === "/doctors/new" && canCreate) {
      setEditing(null); form.resetFields(); setOpen(true);
    }
  }, [location.pathname, canCreate, form]);

  const close = () => {
    setOpen(false); setEditing(null); form.resetFields();
    if (location.pathname === "/doctors/new") navigate("/doctors", { replace: true });
  };
  const save = async (values: DoctorValues) => {
    setSaving(true); setError(null);
    try {
      const doctor = {
        full_name: values.full_name.trim(),
        specialization: values.specialization.trim(),
        registration_number: values.registration_number.trim(),
        phone: values.phone.trim(),
        email: values.email.trim(),
      };
      const result = editing
        ? await supabase.from("doctors").update(doctor).eq("clinic_id", profile.clinic_id).eq("id", editing.id).select("id").single()
        : await supabase.from("doctors").insert({ ...doctor, clinic_id: profile.clinic_id }).select("id").single();
      if (result.error) throw new Error(result.error.message);
      close(); setRevision((value) => value + 1);
    } catch (err) {
      setError(err instanceof Error ? `Unable to save doctor: ${err.message}` : "Unable to save doctor.");
    } finally { setSaving(false); }
  };

  return <div className="dashboard-page">
    <Space style={{ width: "100%", justifyContent: "space-between", marginBottom: 20 }}>
      <div><Typography.Title level={2}>Doctors</Typography.Title><Typography.Text type="secondary">Doctor directory records do not create login accounts.</Typography.Text></div>
      {canCreate && <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate("/doctors/new")}>Add Doctor</Button>}
    </Space>
    {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
    {availability.error && <Alert type="error" showIcon message={availability.error} style={{ marginBottom: 16 }} />}
    <Card>
      <DirectorySearch<SearchField> label="Doctors" criteria={searchCriteria} field={searchField} query={query}
        placeholder={searchField === "all" ? "Search name, specialization, registration number, phone or email"
          : `Search by ${searchCriteria.find(({ value }) => value === searchField)?.label.toLowerCase()}`}
        onFieldChange={(field) => { setSearchField(field); setPage(1); }}
        onQueryChange={(value) => { setQuery(value); setPage(1); }} onClear={clearSearch} />
      <div className="directory-search-caption" role="status">
        {loading ? "Loading doctors..." : `Showing ${filtered.length} of ${doctors.length} doctors`}
      </div>
      <Table bordered rowKey="id" loading={loading} dataSource={filtered} scroll={{ x: 1100 }}
        pagination={{ current: page, onChange: (next) => setPage(next) }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={query.trim() ? "No doctors match your search." : "No doctors in this clinic."}>
          {query.trim() && <Button onClick={clearSearch}>Clear search</Button>}
        </Empty> }} columns={[
      { title: "Name", dataIndex: "full_name" },
      { title: "Specialization", dataIndex: "specialization" },
      { title: "Available now", key: "availability", render: (_: unknown, doctor: Doctor) =>
        <DoctorAvailabilityTag status={statuses.get(doctor.id)} loading={availability.loading} /> },
      { title: "Registration number", dataIndex: "registration_number" },
      { title: "Phone", dataIndex: "phone" },
      { title: "Email", dataIndex: "email" },
      { title: "Actions", key: "actions", width: 260, render: (_: unknown, doctor: Doctor) =>
        <Space className="doctor-actions" size={6}>
          <Button className="doctor-view-button" icon={<EyeOutlined />} aria-label={`View weekly availability for ${doctor.full_name}`}
            onClick={() => setScheduleDialog({ doctor, readOnly: true })}>View</Button>
          {canEdit && <Button type="text" icon={<EditOutlined />} onClick={() => {
          setEditing(doctor); setError(null);
          form.setFieldsValue({
            ...doctor, specialization: doctor.specialization || undefined,
            registration_number: doctor.registration_number || undefined, phone: doctor.phone || undefined, email: doctor.email || undefined,
          });
          setOpen(true);
        }}>Edit</Button>}
          <Dropdown trigger={["click"]} placement="bottomRight" overlayClassName="doctor-actions-menu"
            menu={{ items: [{
              key: "schedule", icon: <CalendarOutlined />, label: <div className="doctor-actions-menu-copy">
                <span>Schedule</span><small>Manage weekly days and hours</small>
              </div>,
            }], onClick: () => setScheduleDialog({ doctor, readOnly: false }) }}>
            <Button className="doctor-more-button" icon={<EllipsisOutlined />} aria-label={`More actions for ${doctor.full_name}`}>
              More <DownOutlined />
            </Button>
          </Dropdown>
        </Space> },
    ]} /></Card>
    {scheduleDialog && <DoctorScheduleModal key={`${profile.clinic_id}:${scheduleDialog.doctor.id}:${scheduleDialog.readOnly}`} clinicId={profile.clinic_id}
      doctor={scheduleDialog.doctor} readOnly={scheduleDialog.readOnly} onClose={() => setScheduleDialog(null)} />}
    <Modal title={editing ? "Edit Doctor" : "Add Doctor"} visible={open && (editing ? canEdit : canCreate)} onCancel={close} onOk={() => form.submit()} confirmLoading={saving} destroyOnClose>
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      <Form form={form} layout="vertical" onFinish={(values) => void save(values)}>
        <Form.Item name="full_name" label="Full name" rules={[{ required: true, whitespace: true, message: "Enter the doctor's name" }]}><Input /></Form.Item>
        <Form.Item name="specialization" label="Specialization" rules={[{ required: true, whitespace: true, message: "Enter a specialization" }]}><Input /></Form.Item>
        <Form.Item name="registration_number" label="Registration number" rules={[{ required: true, whitespace: true, message: "Enter a registration number" }]}><Input /></Form.Item>
        <Form.Item name="phone" label="Phone" rules={[
          { required: true, whitespace: true, message: "Enter a phone number" },
          {
            pattern: /^(?:0[1-9][0-9]{8}|\+94[1-9][0-9]{8})$/,
            transform: (value: string | undefined) => (value || "").replace(/[\s()-]/g, ""),
            message: "Enter a Sri Lankan number, e.g. 0712345678 or +94712345678",
          },
        ]}><Input type="tel" autoComplete="tel" /></Form.Item>
        <Form.Item name="email" label="Email" rules={[
          { required: true, whitespace: true, message: "Enter an email address" },
          { type: "email", transform: (value: string | undefined) => (value || "").trim(), message: "Enter a valid email address" },
        ]}><Input type="email" autoComplete="email" /></Form.Item>
      </Form>
    </Modal>
  </div>;
}

export default function DoctorsPage() {
  const { profile, loading, error } = useStaffAccess();
  if (loading) return <div>Loading clinic access...</div>;
  if (!profile) return <Alert type="error" showIcon message={error || "Select a clinic to view doctors."} />;
  return <ClinicDoctors key={profile.clinic_id} profile={profile} />;
}
