import { useEffect, useState } from "react";
import { Alert, Button, Card, Form, Input, InputNumber, Typography } from "antd";
import { useNavigate } from "react-router-dom";
import type { StaffProfile } from "../../../hooks/useStaffAccess";
import { supabase } from "../../../services/supabase/client";

interface NumberSettings {
  prefix: string;
  number_width: number;
  preview: string;
}

export default function PatientNumberSettings({ profile }: { profile: StaffProfile }) {
  const navigate = useNavigate();
  const [form] = Form.useForm<NumberSettings>();
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [preview, setPreview] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void supabase.rpc("get_patient_numbering", { p_clinic_id: profile.clinic_id })
      .single().overrideTypes<NumberSettings, { merge: false }>()
      .then(({ data, error: resultError }) => {
        if (!active) return;
        if (resultError) setError(resultError.code === "PGRST202"
          ? "Patient numbering has not been set up in the database. Ask your administrator to apply the patient numbering SQL script."
          : `Unable to load patient numbering: ${resultError.message}`);
        else if (!data) setError("The database did not return patient numbering settings.");
        else {
          form.setFieldsValue(data);
          setPreview(data.preview);
          setLoaded(true);
        }
        setLoading(false);
      });
    return () => { active = false; };
  }, [form, profile.clinic_id, revision]);

  const save = async (values: NumberSettings) => {
    setSaving(true); setError(null); setSuccess(false);
    const result = await supabase.rpc("set_patient_numbering", {
      p_clinic_id: profile.clinic_id, p_prefix: values.prefix, p_number_width: values.number_width,
    });
    if (result.error) {
      setError(`Unable to save patient numbering: ${result.error.message}`);
    } else {
      const current = await supabase.rpc("get_patient_numbering", { p_clinic_id: profile.clinic_id })
        .single().overrideTypes<NumberSettings, { merge: false }>();
      if (current.error) setError(`Settings saved, but the preview could not be loaded: ${current.error.message}`);
      else if (!current.data) setError("Settings saved, but the database did not return the number preview.");
      else { setPreview(current.data.preview); setSuccess(true); }
    }
    setSaving(false);
  };

  return <div className="dashboard-page">
    <Button type="link" onClick={() => navigate("/settings")} style={{ paddingLeft: 0 }}>← Settings</Button>
    <Typography.Title level={2}>Patient number definitions</Typography.Title>
    {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
    {success && <Alert type="success" showIcon message="Patient numbering saved." style={{ marginBottom: 16 }} />}
    {!loaded && !loading && <Button onClick={() => setRevision((value) => value + 1)}>Retry</Button>}
    {(loaded || loading) && <Card title="Patient numbering" loading={loading}>
      {loaded && <Form form={form} layout="vertical" disabled={saving} onFinish={(values) => void save(values)}>
        <Form.Item name="prefix" label="Prefix" rules={[
          { required: true, message: "Enter a prefix" },
          { pattern: /^[A-Za-z0-9_-]{1,20}$/, message: "Use 1–20 letters, numbers, underscores or hyphens" },
        ]}><Input maxLength={20} /></Form.Item>
        <Form.Item name="number_width" label="Minimum number of digits" rules={[{ required: true, type: "integer", min: 1, max: 12 }]}>
          <InputNumber min={1} max={12} precision={0} />
        </Form.Item>
        <Typography.Paragraph>Next number preview with saved settings: {preview}</Typography.Paragraph>
        <Typography.Paragraph type="secondary">The sequence continues when the format changes. Existing patient numbers are not changed; the final number is assigned when the patient is saved.</Typography.Paragraph>
        <Button type="primary" htmlType="submit" loading={saving}>Save patient numbering</Button>
      </Form>}
    </Card>}
  </div>;
}
