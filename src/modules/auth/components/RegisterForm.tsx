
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
    const [loading, setLoading] = useState(false);
    const [resending, setResending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState<string | null>(null);
    const [resendSuccess, setResendSuccess] = useState<string | null>(null);
    const [pendingEmail, setPendingEmail] = useState("");

    const { register } = useAuth();
    const navigate = useNavigate();

    const handleSubmit = async (values: RegisterFormValues) => {
        setLoading(true);
        setError(null);
        setSuccess(null);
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
            setSuccess(
                "Check your inbox and spam folder, then open the confirmation link to submit your clinic access request."
            );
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
        setSuccess(null);
        setResendSuccess(null);
        try {
            await authService.resendConfirmation(email, clinicId);
            setPendingEmail(email);
            setResendSuccess("If this address has an unconfirmed registration, a new confirmation email will arrive shortly.");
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

            {success && (
                <Alert
                    message={success}
                    type="success"
                    showIcon
                    className="mb-5"
                />
            )}
            {resendSuccess && (
                <Alert
                    message={resendSuccess}
                    type="success"
                    showIcon
                    className="mb-5"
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
                    />
                </Form.Item>

                <Form.Item className="mb-0">
                    <Button
                        type="primary"
                        htmlType="submit"
                        size="large"
                        block
                        loading={loading}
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
                >
                    Resend confirmation email
                </Button>
                {pendingEmail && <div className="text-center text-xs text-gray-500">Confirmation pending for {pendingEmail}</div>}
            </Form>
        </div>
    );
};

export default RegisterForm;
