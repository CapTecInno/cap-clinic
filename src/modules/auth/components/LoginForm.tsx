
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
} from "@ant-design/icons";
import { isAuthApiError } from "@supabase/supabase-js";
import { useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "../hooks/useAuth";
import { authService } from "../../../services/supabase/auth.service";

interface LoginFormValues {
    email: string;
    password: string;
}

const LoginForm: React.FC = () => {
    const [form] = Form.useForm<LoginFormValues>();
    const [loading, setLoading] = useState(false);
    const [resetting, setResetting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState<string | null>(null);

    const { login } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const returnTo = (location.state as { returnTo?: unknown } | null)?.returnTo;

    const handleSubmit = async (values: LoginFormValues) => {
        setLoading(true);
        setError(null);
        setSuccess(null);

        try {
            await login(values.email.trim(), values.password);
            navigate(
                typeof returnTo === "string" && returnTo.startsWith("/register/complete?clinicId=")
                    ? returnTo
                    : "/",
                { replace: true }
            );
        } catch (err) {
            const message =
                isAuthApiError(err) && err.code === "email_not_confirmed"
                    ? "Please confirm your email before signing in. Check your inbox and spam folder. For self-registration, reopen your clinic registration link to request another confirmation email; for an invitation, contact your clinic administrator."
                    : err instanceof Error
                    ? err.message
                    : "Unable to sign in. Please try again.";

            setError(message);
        } finally {
            setLoading(false);
        }
    };

    const handleReset = async () => {
        let email: string;
        try {
            const values = await form.validateFields(["email"]);
            email = values.email.trim();
        } catch {
            return;
        }
        setResetting(true);
        setError(null);
        setSuccess(null);
        try {
            await authService.resetPassword(email);
            setSuccess("If an account exists for this address, check your inbox for a password reset link.");
        } catch (err) {
            setError(err instanceof Error ? err.message : "Unable to send a password reset email.");
        } finally {
            setResetting(false);
        }
    };

    return (
        <div className="w-full">
            <Form
                form={form}
                layout="vertical"
                requiredMark={false}
                onFinish={handleSubmit}
            >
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
                        closable
                        className="mb-5"
                        onClose={() => setSuccess(null)}
                    />
                )}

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
                            message: "Please enter your password",
                        },
                    ]}
                >
                    <Input.Password
                        size="large"
                        prefix={<LockOutlined />}
                        placeholder="Enter your password"
                        autoComplete="current-password"
                    />
                </Form.Item>

                <div className="flex justify-end mb-5">
                    <Button type="link" htmlType="button" loading={resetting} onClick={() => void handleReset()}>
                        Forgot password?
                    </Button>
                </div>

                <Form.Item className="mb-0">
                    <Button
                        type="primary"
                        htmlType="submit"
                        size="large"
                        block
                        loading={loading}
                    >
                        Sign In
                    </Button>
                </Form.Item>
            </Form>
        </div>
    );
};

export default LoginForm;
