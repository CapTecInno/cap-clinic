import { useEffect, useState } from "react";
import { Alert, Button, Card, Checkbox, Form, Input, Modal, Space, Table, Tag, Typography } from "antd";
import { PlusOutlined, ReloadOutlined, SafetyCertificateOutlined } from "@ant-design/icons";
import { useNavigate } from "react-router-dom";
import { permissionScreens } from "../../../config/permissions";
import { useStaffAccess } from "../../../hooks/useStaffAccess";
import { accessApi, type CustomRole, type CustomRoleValues } from "../access.api";

const systemRoles = [
  { name: "Administrator", description: "Full clinic access. Owner accounts and administrator protections remain unchanged." },
  { name: "Doctor", description: "Clinical staff role. Configure its permissions in System permission grants." },
  { name: "Receptionist", description: "Front-desk staff role. Configure its permissions in System permission grants." },
];
const actionLabel = (action: string) => action === "status" ? "Change status" : action === "pay" ? "Record payment" : action[0].toUpperCase() + action.slice(1);

export default function RoleSettings({ clinicId }: { clinicId: string }) {
  const navigate = useNavigate();
  const { refreshAccess } = useStaffAccess();
  const [roles, setRoles] = useState<CustomRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState<{ role?: CustomRole } | null>(null);
  const [form] = Form.useForm<CustomRoleValues>();
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(null);
    void accessApi.roles(clinicId, controller.signal).then((result) => {
      if (!controller.signal.aborted) { setRoles(result.roles); setLoaded(true); }
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) { setLoaded(false); setError(err instanceof Error ? err.message : "Unable to load custom roles."); }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [clinicId, revision]);
  const open = (role?: CustomRole) => {
    setError(null); setSuccess(null);
    form.setFieldsValue(role ? { name: role.name, description: role.description, permissions: [...role.permissions] }
      : { name: "", description: "", permissions: [] });
    setEditor({ role });
  };
  const save = async (values: CustomRoleValues) => {
    if (!editor) return;
    setSaving(true); setError(null); setSuccess(null);
    try {
      await accessApi.saveRole(clinicId, { ...values, name: values.name.trim(), description: values.description.trim() }, editor.role);
      setSuccess(editor.role ? "Role updated. Assigned staff use these permissions on subsequent operations." : "Role created. You can now assign it in Staff access.");
      setEditor(null); setRevision((value) => value + 1); refreshAccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save this role.");
    } finally { setSaving(false); }
  };
  return <div className="dashboard-page">
    <Button type="link" style={{ paddingLeft: 0 }} onClick={() => navigate("/settings")}>Back to Settings</Button>
    <Space wrap style={{ width: "100%", justifyContent: "space-between", marginBottom: 20 }}>
      <div><Typography.Title level={2}><SafetyCertificateOutlined /> Role management</Typography.Title>
        <Typography.Text type="secondary">Create clinic roles such as Nurse or Pharmacist, define their permissions, and assign them to staff.</Typography.Text></div>
      <Space wrap>
        <Button icon={<ReloadOutlined />} loading={loading} disabled={saving} onClick={() => setRevision((value) => value + 1)}>Reload</Button>
        <Button onClick={() => navigate("/settings/staff")}>Staff access</Button>
        <Button type="primary" icon={<PlusOutlined />} disabled={!loaded || loading || saving} onClick={() => open()}>Create role</Button>
      </Space>
    </Space>
    {error && <Alert showIcon type="error" message={error} style={{ marginBottom: 16 }} />}
    {success && <Alert showIcon type="success" message={success} style={{ marginBottom: 16 }} />}
    <Card title="System roles" style={{ marginBottom: 20 }}>
      <Table bordered rowKey="name" pagination={false} dataSource={systemRoles} scroll={{ x: 650 }} columns={[
        { title: "Role", dataIndex: "name", render: (name: string) => <Space><Typography.Text strong>{name}</Typography.Text><Tag>Protected</Tag></Space> },
        { title: "Description", dataIndex: "description" },
        { title: "", key: "actions", render: () => <Button onClick={() => navigate("/settings/permissions")}>Permissions</Button> },
      ]} />
    </Card>
    <Card title="Custom clinic roles" loading={loading}>
      <Table bordered rowKey="id" dataSource={loaded ? roles : []} scroll={{ x: 650 }}
        locale={{ emptyText: loaded ? "No custom roles yet. Create a role to get started." : "Custom role definitions are unavailable." }}
        columns={[
          { title: "Role name", dataIndex: "name", render: (name: string) => <Typography.Text strong>{name}</Typography.Text> },
          { title: "Description", dataIndex: "description" },
          { title: "Permissions", key: "permissions", render: (_: unknown, role: CustomRole) => <Tag color={role.permissions.length ? "blue" : "orange"}>{role.permissions.length ? `${role.permissions.length} permissions` : "No screen access"}</Tag> },
          { title: "", key: "actions", render: (_: unknown, role: CustomRole) => <Button disabled={saving || !loaded} onClick={() => open(role)}>Edit role</Button> },
        ]} />
    </Card>
    <Modal title={editor?.role ? `Edit role / ${editor.role.name}` : "Create clinic role"} visible={Boolean(editor)}
      width={760} bodyStyle={{ maxHeight: "65vh", overflowY: "auto" }} confirmLoading={saving} closable={!saving}
      maskClosable={!saving} cancelButtonProps={{ disabled: saving }} onCancel={() => setEditor(null)}
      onOk={() => form.submit()} okText={editor?.role ? "Save role" : "Create role"}>
      {error && <Alert showIcon type="error" message={error} style={{ marginBottom: 16 }} />}
      <Form<CustomRoleValues> form={form} layout="vertical" disabled={saving} onFinish={(values) => void save(values)}>
        <Form.Item name="name" label="Role name" rules={[{ required: true, whitespace: true, max: 80, message: "Enter a role name (up to 80 characters)." }]}>
          <Input maxLength={80} placeholder="For example, Nurse" />
        </Form.Item>
        <Form.Item name="description" label="Description" rules={[{ max: 300 }]}><Input.TextArea maxLength={300} rows={2} /></Form.Item>
        <Typography.Paragraph type="secondary">New roles start with no permissions. Actions require View for the same screen. Dashboard requires viewing Patients, Doctors and Appointments. Settings and access administration remain administrator-only.</Typography.Paragraph>
        <Form.Item name="permissions" label="Screen and action permissions">
          <Checkbox.Group style={{ width: "100%" }}>
            {permissionScreens.filter((screen) => screen.key !== "settings").map((screen) => <div key={screen.key} style={{ padding: "12px 0", borderBottom: "1px solid #f0f0f0" }}>
              <Typography.Text strong style={{ display: "block", marginBottom: 8 }}>{screen.label}</Typography.Text>
              <Space wrap>{screen.actions.map((action) => <Checkbox key={action} value={`${screen.key}.${action}`} aria-label={`${screen.label} ${actionLabel(action)}`}>{actionLabel(action)}</Checkbox>)}</Space>
            </div>)}
          </Checkbox.Group>
        </Form.Item>
      </Form>
    </Modal>
  </div>;
}
