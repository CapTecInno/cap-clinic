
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

interface RegisterFormValues {
    fullName: string;
    email: string;
    password: string;
    confirmPassword: string;
}

const RegisterForm: React.FC = () => {
    const [form] = Form.useForm<RegisterFormValues>();
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState<string | null>(null);

    const { register } = useAuth();
    const navigate = useNavigate();

    const handleSubmit = async (values: RegisterFormValues) => {
        setLoading(true);
        setError(null);
        setSuccess(null);

        try {
            const result = await register(
                values.fullName.trim(),
                values.email.trim(),
                values.password
            );

            if (result.session) {
                navigate("/dashboard", { replace: true });
                return;
            }

            setSuccess(
                "Please check your inbox and spam folder for a confirmation link before signing in. If the link expires, you can request a new one on the sign-in page."
            );

            form.resetFields();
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
            </Form>
        </div>
    );
};

export default RegisterForm;
