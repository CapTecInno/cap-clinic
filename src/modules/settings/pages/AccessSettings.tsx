import { useEffect, useState } from "react";
import { Alert, Button, Card, Checkbox, Form, Input, Modal, Popconfirm, Select, Space, Table, Tag, Typography } from "antd";
import { useNavigate } from "react-router-dom";
import { useStaffAccess } from "../../../hooks/useStaffAccess";
import { permissionScreens, type EditableRole, type Permission } from "../../../config/permissions";
import { clinicTime } from "../../appointments/appointment.utils";
import { accessApi, type AccessDefinitions, type CustomRole, type RoleAssignment, type StaffDirectory, type StaffInvitation, type StaffMember } from "../access.api";

const roles = [{ value: "admin", label: "Administrator" }, { value: "doctor", label: "Doctor" }, { value: "receptionist", label: "Receptionist" }];
const roleLabel = (role: string) => role === "owner" ? "Administrator (owner)" : roles.find((item) => item.value === role)?.label || role;
const assignment = (value: string): RoleAssignment => {
  if (value === "admin" || value === "doctor" || value === "receptionist") return { role: value };
  if (value.startsWith("custom:")) return { role: "doctor", custom_role_id: value.slice(7) };
  throw new Error("Choose a valid clinic role.");
};
const permissionRows = permissionScreens.flatMap((screen) => screen.actions.map((action) => ({
  key: `${screen.key}.${action}` as Permission, screen: screen.label, locked: screen.key === "settings",
  action: action === "status" ? "Change visit status" : action === "pay" ? "Record payment" : action[0].toUpperCase() + action.slice(1),
})));

export default function AccessSettings({ clinicId, mode }: { clinicId: string; mode: "permissions" | "staff" }) {
  const { profile, refreshAccess, accessSetupRequired } = useStaffAccess();
  const navigate = useNavigate();
  const [definitions, setDefinitions] = useState<AccessDefinitions | null>(null);
  const [directory, setDirectory] = useState<StaffDirectory | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [invitationKey, setInvitationKey] = useState<string | null>(null);
  const [editing, setEditing] = useState<StaffMember | null>(null);
  const [customRoles, setCustomRoles] = useState<CustomRole[]>([]);
  const [customRoleError, setCustomRoleError] = useState<string | null>(null);
  const [form] = Form.useForm<{ email: string; role: string }>();
  const [roleForm] = Form.useForm<{ role: string }>();
  const roleOptions = [...roles, ...customRoles.map((item) => ({ value: `custom:${item.id}`, label: item.name }))];
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(null);
    if (accessSetupRequired) { setLoading(false); return () => controller.abort(); }
    const load = mode === "permissions"
      ? accessApi.definitions(clinicId, controller.signal).then((result) => { if (!controller.signal.aborted) setDefinitions(result); })
      : accessApi.staff(clinicId, controller.signal).then((result) => { if (!controller.signal.aborted) setDirectory(result); });
    void load.catch((err: unknown) => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Unable to load access definitions."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [clinicId, mode, revision, accessSetupRequired]);
  useEffect(() => {
    const controller = new AbortController();
    setCustomRoleError(null); setCustomRoles([]);
    if (mode === "staff" && !accessSetupRequired) {
      void accessApi.roles(clinicId, controller.signal).then((result) => {
        if (!controller.signal.aborted) setCustomRoles(result.roles);
      }).catch((err: unknown) => {
        if (!controller.signal.aborted) setCustomRoleError(err instanceof Error ? err.message : "Unable to load custom roles.");
      });
    }
    return () => controller.abort();
  }, [clinicId, mode, revision, accessSetupRequired]);
  const run = async (operation: () => Promise<unknown>, message: string, onSaved?: () => void) => {
    setSaving(true); setError(null); setSuccess(null);
    try { await operation(); setSuccess(message); onSaved?.(); setRevision((value) => value + 1); refreshAccess(); }
    catch (err) { setError(err instanceof Error ? err.message : "Unable to save staff access."); }
    finally { setSaving(false); }
  };
  const toggle = (role: EditableRole, permission: Permission, checked: boolean) => {
    setDefinitions((current) => current && ({ ...current, roles: { ...current.roles,
      [role]: checked ? [...current.roles[role], permission] : current.roles[role].filter((value) => value !== permission),
    } }));
  };
  return <div className="dashboard-page">
    <Button type="link" onClick={() => navigate("/settings")} style={{ paddingLeft: 0 }}>Back to Settings</Button>
    <Space style={{ width: "100%", justifyContent: "space-between", marginBottom: 16 }} wrap>
      <div><Typography.Title level={2}>{mode === "permissions" ? "System permission grants" : "Staff access"}</Typography.Title>
        <Typography.Text type="secondary">{mode === "permissions" ? "Choose screen and action permissions for each existing staff role." : "Invite staff by email and manage their clinic role. Names and email addresses come from Authentication."}</Typography.Text></div>
      <Space><Button loading={loading} disabled={saving} onClick={() => { refreshAccess(); setRevision((value) => value + 1); }}>Reload</Button>
        {mode === "staff" && <Button type="primary" disabled={saving || accessSetupRequired} onClick={() => { form.resetFields(); setInvitationKey(crypto.randomUUID()); setError(null); }}>Invite staff</Button>}</Space>
    </Space>
    {error && <Alert showIcon type="error" message={error} style={{ marginBottom: 16 }} />}
    {success && <Alert showIcon type="success" message={success} style={{ marginBottom: 16 }} />}
    {customRoleError && <Alert showIcon type="error" message={customRoleError} style={{ marginBottom: 16 }} />}
    {accessSetupRequired ? <Alert type="info" showIcon message="Staff access definitions need the database upgrade."
      description="Your existing owner/administrator access remains active. Apply existing_clinic_access.sql after the numbering, appointment and billing upgrades, then select Reload. Staff invitations and configurable role permissions remain unavailable until setup is complete." />
      : mode === "permissions" ? <Card loading={loading}>
      <Typography.Paragraph>Administrators retain all permissions. Settings and staff management cannot be granted to other roles. Create, edit and workflow actions require View for the same screen. Dashboard requires viewing Patients, Doctors and Appointments.</Typography.Paragraph>
      <Button type="link" onClick={() => navigate("/settings/roles")}>Manage custom roles and their permissions</Button>
      {definitions && <><Table rowKey="key" pagination={false} scroll={{ x: 650 }} dataSource={permissionRows} columns={[
        { title: "Screen", dataIndex: "screen" }, { title: "Permission", dataIndex: "action" },
        { title: "Administrator", render: () => <Checkbox checked disabled aria-label="Administrator permission (fixed)" /> },
        ...(["doctor", "receptionist"] as EditableRole[]).map((role) => ({
          title: roleLabel(role), key: role, render: (_: unknown, row: typeof permissionRows[number]) => <Checkbox
            aria-label={`${roleLabel(role)} ${row.screen} ${row.action}`} disabled={saving || row.locked}
            checked={definitions.roles[role].includes(row.key)} onChange={(event) => toggle(role, row.key, event.target.checked)} />,
        })),
      ]} /><Button type="primary" loading={saving} style={{ marginTop: 20 }} onClick={() => void run(() => accessApi.save(clinicId, definitions), "Role permissions saved. Database checks apply to subsequent operations; other screens refresh permissions on focus or within a minute.")}>Save permissions</Button></>}
    </Card> : <>
      <Card loading={loading} title="Clinic staff">
        <Table rowKey="user_id" dataSource={directory?.staff || []} scroll={{ x: 700 }} columns={[
          { title: "Name", dataIndex: "full_name" }, { title: "Authentication email", dataIndex: "email" },
          { title: "Role", dataIndex: "role", render: (role: string, member: StaffMember) => <Tag>{member.role_name || roleLabel(role)}</Tag> },
          { title: "Last sign in", dataIndex: "last_sign_in_at", render: (date: string | null) => date ? clinicTime(date).format("DD MMM YYYY, h:mm A") : "Not signed in yet" },
          { title: "", key: "actions", render: (_: unknown, member: StaffMember) => member.role === "owner" || member.user_id === profile?.user_id
            ? <Typography.Text type="secondary">{member.role === "owner" ? "Owner protected" : "Your account"}</Typography.Text>
            : <Button disabled={saving} onClick={() => { setEditing(member); roleForm.setFieldsValue({ role: member.custom_role_id ? `custom:${member.custom_role_id}` : member.role }); }}>Change role</Button> },
        ]} />
      </Card>
      <Card title="Recent invitations" style={{ marginTop: 20 }}>
        <Typography.Paragraph type="secondary">If delivery is uncertain, Check delivery reconciles the Authentication account without sending another email. Cancel closes an unconfirmed request; it does not delete an account or revoke an email already sent.</Typography.Paragraph>
        <Table rowKey="id" dataSource={directory?.invitations || []} scroll={{ x: 650 }} columns={[
          { title: "Email", dataIndex: "email" }, { title: "Role", dataIndex: "role", render: (role: string, invitation: StaffDirectory["invitations"][number]) => invitation.role_name || roleLabel(role) },
          { title: "Status", dataIndex: "state", render: (state: string) => <Tag>{state === "sending" ? "Delivery / access unconfirmed" : state}</Tag> },
          { title: "Requested", dataIndex: "created_at", render: (date: string) => clinicTime(date).format("DD MMM YYYY, h:mm A") },
          { title: "", key: "actions", render: (_: unknown, invitation: StaffInvitation) => invitation.state === "sending" && <Space>
            <Button disabled={saving} onClick={() => void run(() => accessApi.invite(clinicId, invitation), "Invitation confirmed and clinic access assigned.")}>Check delivery</Button>
            <Popconfirm title="Close this unconfirmed invitation without deleting its Authentication account?" onConfirm={() => void run(() => accessApi.close(clinicId, invitation.id), "Invitation closed.")}><Button disabled={saving}>Cancel request</Button></Popconfirm>
          </Space> },
        ]} />
      </Card>
    </>}
    <Modal title="Invite clinic staff" visible={Boolean(invitationKey)} confirmLoading={saving} closable={!saving} maskClosable={!saving}
      cancelButtonProps={{ disabled: saving }} onCancel={() => setInvitationKey(null)} onOk={() => form.submit()} okText="Send invitation">
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      <Form form={form} layout="vertical" disabled={saving} initialValues={{ role: "receptionist" }} onFinish={(values) => {
        if (invitationKey) void run(() => accessApi.invite(clinicId, { ...assignment(values.role), email: values.email.trim(), request_key: invitationKey }), "Invitation confirmed. The staff member can set their password from the email.", () => setInvitationKey(null));
      }}>
        <Form.Item name="email" label="Authentication email" rules={[{ required: true }, { type: "email" }]}><Input type="email" autoComplete="off" /></Form.Item>
        <Form.Item name="role" label="Clinic role" rules={[{ required: true }]}><Select options={roleOptions} /></Form.Item>
        <Typography.Text type="secondary">Staff choose their own name and password when accepting. Never enter their password here. Retrying this form will not send duplicate invitations; close and reopen to change an already-submitted email or role.</Typography.Text>
      </Form>
    </Modal>
    <Modal title={`Change role / ${editing?.email || ""}`} visible={Boolean(editing)} confirmLoading={saving}
      closable={!saving} maskClosable={!saving} cancelButtonProps={{ disabled: saving }} onCancel={() => setEditing(null)} onOk={() => roleForm.submit()}>
      <Form form={roleForm} layout="vertical" disabled={saving} onFinish={(values) => {
        if (editing) void run(() => accessApi.role(clinicId, editing.user_id, assignment(values.role)), "Staff role updated.", () => setEditing(null));
      }}><Form.Item name="role" label="Clinic role" rules={[{ required: true }]}><Select options={roleOptions} /></Form.Item></Form>
      {error && <Alert type="error" showIcon message={error} />}
    </Modal>
  </div>;
}
