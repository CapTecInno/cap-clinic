
import React, { useState } from "react";
import {
    Alert,
    Button,
    Form,
    Input,
} from "antd";
import {
    LockOutlined,
    MailOutlined,
    UserOutlined,
} from "@ant-design/icons";
import { useNavigate } from "react-router-dom";

import { useAuth } from "../hooks/useAuth";
import { authService } from "../../../services/supabase/auth.service";

interface RegisterFormValues {
    fullName: string;
    email: string;
    password: string;
    confirmPassword: string;
}

const RegisterForm: React.FC<{ clinicId: string }> = ({ clinicId }) => {
    const [form] = Form.useForm<RegisterFormValues>();
    const emailValue = Form.useWatch("email", form);
    const [loading, setLoading] = useState(false);
    const [resending, setResending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [resendSuccess, setResendSuccess] = useState<string | null>(null);
    const [pendingEmail, setPendingEmail] = useState("");

    const { register } = useAuth();
    const navigate = useNavigate();

    const handleSubmit = async (values: RegisterFormValues) => {
        if (pendingEmail) return;
        setLoading(true);
        setError(null);
        setResendSuccess(null);

        try {
            const result = await register(
                values.fullName.trim(),
                values.email.trim(),
                values.password,
                clinicId
            );

            if (result.session) {
                navigate(`/register/complete?clinicId=${encodeURIComponent(clinicId)}`, { replace: true });
                return;
            }

            setPendingEmail(values.email.trim());
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Registration failed. Please try again."
            );
        } finally {
            setLoading(false);
        }
    };

    const handleResend = async () => {
        let email: string;
        try {
            const values = await form.validateFields(["email"]);
            email = values.email.trim();
        } catch {
            return;
        }
        setResending(true);
        setError(null);
        setResendSuccess(null);
        try {
            await authService.resendConfirmation(email, clinicId);
            setPendingEmail(email);
            setResendSuccess("A new confirmation link has been requested. Check your inbox and spam folder.");
        } catch (err) {
            setError(err instanceof Error ? err.message : "Unable to resend the confirmation email.");
        } finally {
            setResending(false);
        }
    };

    return (
        <div className="w-full">
            {error && (
                <Alert
                    message={error}
                    type="error"
                    showIcon
                    closable
                    className="mb-5"
                    onClose={() => setError(null)}
                />
            )}

            <Form
                form={form}
                layout="vertical"
                requiredMark={false}
                onFinish={handleSubmit}
            >
                <Form.Item
                    label="Full Name"
                    name="fullName"
                    rules={[
                        {
                            required: true,
                            message: "Please enter your full name",
                        },
                        {
                            min: 2,
                            message: "Name must contain at least 2 characters",
                        },
                    ]}
                >
                    <Input
                        size="large"
                        prefix={<UserOutlined />}
                        placeholder="Enter your full name"
                        autoComplete="name"
                        disabled={Boolean(pendingEmail)}
                    />
                </Form.Item>

                <Form.Item
                    label="Email Address"
                    name="email"
                    rules={[
                        {
                            required: true,
                            message: "Please enter your email address",
                        },
                        {
                            type: "email",
                            message: "Please enter a valid email address",
                        },
                    ]}
                >
                    <Input
                        size="large"
                        prefix={<MailOutlined />}
                        placeholder="Enter your email"
                        autoComplete="email"
                        disabled={Boolean(pendingEmail)}
                    />
                </Form.Item>

                <Form.Item
                    label="Password"
                    name="password"
                    rules={[
                        {
                            required: true,
                            message: "Please enter a password",
                        },
                        {
                            min: 8,
                            message: "Password must contain at least 8 characters",
                        },
                    ]}
                >
                    <Input.Password
                        size="large"
                        prefix={<LockOutlined />}
                        placeholder="Create a password"
                        autoComplete="new-password"
                        disabled={Boolean(pendingEmail)}
                    />
                </Form.Item>

                <Form.Item
                    label="Confirm Password"
                    name="confirmPassword"
                    dependencies={["password"]}
                    rules={[
                        {
                            required: true,
                            message: "Please confirm your password",
                        },
                        ({ getFieldValue }) => ({
                            validator(_, value) {
                                if (!value || getFieldValue("password") === value) {
                                    return Promise.resolve();
                                }

                                return Promise.reject(
                                    new Error("Passwords do not match")
                                );
                            },
                        }),
                    ]}
                >
                    <Input.Password
                        size="large"
                        prefix={<LockOutlined />}
                        placeholder="Confirm your password"
                        autoComplete="new-password"
                        disabled={Boolean(pendingEmail)}
                    />
                </Form.Item>

                <Form.Item className="mb-0">
                    <Button
                        type="primary"
                        htmlType="submit"
                        size="large"
                        block
                        loading={loading}
                        disabled={Boolean(pendingEmail)}
                    >
                        Create Account
                    </Button>
                </Form.Item>
                <Button
                    type="link"
                    htmlType="button"
                    loading={resending}
                    onClick={() => void handleResend()}
                    block
                    disabled={!pendingEmail || !emailValue?.trim() || loading || resending}
                    className="auth-resend-button"
                >
                    Resend confirmation email
                </Button>
                {pendingEmail && (
                    <section className="auth-confirmation-status" role="status" aria-live="polite">
                        <span className="auth-confirmation-icon" aria-hidden="true">
                            <MailOutlined />
                        </span>
                        <div className="auth-confirmation-copy">
                            <strong>Check your inbox</strong>
                            <span>We requested a confirmation link for</span>
                            <b>{pendingEmail}</b>
                            <span>Open the link to verify your email and continue. Check your spam folder too.</span>
                            {resendSuccess && <span className="auth-resend-feedback">{resendSuccess}</span>}
                        </div>
                    </section>
                )}
            </Form>
        </div>
    );
};

export default RegisterForm;
