import { useEffect, useState } from "react";
import { Alert, Button, Card, Form, Input, Modal, Space, Switch, Table, Tag, Typography } from "antd";
import { useNavigate } from "react-router-dom";
import { clinicConfig } from "../../../config/clinic.config";
import type { StaffProfile } from "../../../hooks/useStaffAccess";
import { supabase } from "../../../services/supabase/client";
import { fetchAll } from "../../../services/supabase/fetchAll";

interface Service {
  id: string;
  name: string;
  description: string | null;
  price: string;
  is_active: boolean;
}
interface ServiceValues {
  name: string;
  description?: string;
  price: string;
  is_active: boolean;
}

export default function ServicesSettings({ profile }: { profile: StaffProfile }) {
  const navigate = useNavigate();
  const [form] = Form.useForm<ServiceValues>();
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Service | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setServices([]);
    void fetchAll<Service>((from, to) => supabase.from("services")
      .select("id, name, description, price::text, is_active", { count: "exact" })
      .eq("clinic_id", profile.clinic_id).order("name").order("id").range(from, to)
      .overrideTypes<Service[], { merge: false }>())
      .then((data) => { if (active) setServices(data); })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? `Unable to load services: ${err.message}` : "Unable to load services.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [profile.clinic_id, revision]);

  const close = () => {
    setOpen(false);
    setEditing(null);
    form.resetFields();
  };
  const save = async (values: ServiceValues) => {
    setSaving(true);
    setError(null);
    try {
      const service = {
        name: values.name.trim(),
        description: values.description?.trim() || null,
        price: values.price.trim(),
        is_active: values.is_active,
      };
      const result = editing
        ? await supabase.from("services").update(service).eq("clinic_id", profile.clinic_id).eq("id", editing.id).select("id").single()
        : await supabase.from("services").insert({ ...service, clinic_id: profile.clinic_id }).select("id").single();
      if (result.error) throw new Error(result.error.message);
      close();
      setRevision((value) => value + 1);
    } catch (err) {
      setError(err instanceof Error ? `Unable to save service: ${err.message}` : "Unable to save service.");
    } finally {
      setSaving(false);
    }
  };

  return <div className="dashboard-page">
    <Button type="link" onClick={() => navigate("/settings")} style={{ paddingLeft: 0 }}>← Settings</Button>
    <Space style={{ width: "100%", justifyContent: "space-between", marginBottom: 20 }}>
      <div><Typography.Title level={2}>Service definitions</Typography.Title>
        <Typography.Text type="secondary">Manage the clinic's service catalogue and base prices.</Typography.Text></div>
      <Button type="primary" onClick={() => {
        setError(null); setEditing(null); form.resetFields(); form.setFieldsValue({ is_active: true }); setOpen(true);
      }}>Add service</Button>
    </Space>
    <Typography.Paragraph type="secondary">Active service prices are used when creating invoices. Doctor-specific rates are not configured here.</Typography.Paragraph>
    {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
    <Card><Table bordered rowKey="id" loading={loading} dataSource={services} scroll={{ x: 700 }} columns={[
      { title: "Service", dataIndex: "name" },
      { title: "Description", dataIndex: "description" },
      { title: "Base price", dataIndex: "price", render: (price: string) => `${clinicConfig.locale.currency} ${price}` },
      { title: "Status", dataIndex: "is_active", render: (active: boolean) => <Tag color={active ? "green" : "default"}>{active ? "Active" : "Inactive"}</Tag> },
      { title: "Actions", key: "actions", render: (_: unknown, service: Service) => <Button type="link" onClick={() => {
        setError(null);
        setEditing(service);
        form.setFieldsValue({
          name: service.name, description: service.description || undefined,
          price: service.price, is_active: service.is_active,
        });
        setOpen(true);
      }}>Edit</Button> },
    ]} /></Card>
    <Modal title={editing ? "Edit service" : "Add service"} visible={open} onCancel={close}
      onOk={() => form.submit()} confirmLoading={saving} destroyOnClose>
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      <Form form={form} layout="vertical" disabled={saving} onFinish={(values) => void save(values)}>
        <Form.Item name="name" label="Service name" rules={[{ required: true, whitespace: true, message: "Enter a service name" }]}><Input /></Form.Item>
        <Form.Item name="description" label="Description"><Input.TextArea /></Form.Item>
        <Form.Item name="price" label={`Base price (${clinicConfig.locale.currency})`} rules={[
          { required: true, whitespace: true, message: "Enter a price" },
          { pattern: /^\d+(\.\d{1,2})?$/, message: "Enter a non-negative amount with up to two decimal places" },
        ]}><Input inputMode="decimal" /></Form.Item>
        <Form.Item name="is_active" label="Active" valuePropName="checked"><Switch /></Form.Item>
      </Form>
    </Modal>
  </div>;
}
