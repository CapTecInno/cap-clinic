import React, { useState } from "react";
import { Alert, Button, Card, Form, Input, Typography } from "antd";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../../../contexts/AuthContext";
import { supabase } from "../../../services/supabase/client";

interface PasswordValues { full_name: string; password: string; confirm: string }
const SetPasswordPage: React.FC = () => {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (values: PasswordValues) => {
    setSaving(true); setError(null);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password: values.password, data: { full_name: values.full_name.trim() } });
      if (updateError) throw updateError;
      navigate("/", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to set your password.");
    } finally { setSaving(false); }
  };
  return <div className="auth-layout"><Card className="auth-page" title="Set your password">
    {loading ? <Typography.Text>Checking invitation...</Typography.Text> : !user
      ? <Alert type="error" showIcon message="Your invitation is invalid or expired. Ask your administrator for help." description={<Link to="/login">Return to sign in</Link>} />
      : <>
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        <Form<PasswordValues> layout="vertical" initialValues={{ full_name: typeof user.user_metadata.full_name === "string" ? user.user_metadata.full_name : "" }} onFinish={(values) => void save(values)}>
          <Form.Item name="full_name" label="Your name" rules={[{ required: true, whitespace: true, max: 120, message: "Enter your name (up to 120 characters)" }]}><Input autoComplete="name" /></Form.Item>
          <Form.Item name="password" label="New password" rules={[{ required: true, min: 8, message: "Use at least 8 characters" }]}><Input.Password autoComplete="new-password" /></Form.Item>
          <Form.Item name="confirm" label="Confirm password" dependencies={["password"]} rules={[
            { required: true, message: "Confirm your password" },
            ({ getFieldValue }) => ({ validator(_, value) { return !value || value === getFieldValue("password") ? Promise.resolve() : Promise.reject(new Error("Passwords do not match")); } }),
          ]}><Input.Password autoComplete="new-password" /></Form.Item>
          <Button type="primary" htmlType="submit" loading={saving} block>Set password</Button>
        </Form>
      </>}
  </Card></div>;
};

export default SetPasswordPage;
