
import React from "react";
import { Card, Typography } from "antd";
import { Link } from "react-router-dom";

import LoginForm from "../components/LoginForm";
import { clinicConfig } from "../../../config/clinic.config";
import ClinicLogo from "../../../components/ClinicLogo";
import "./auth.css";

const { Title, Text } = Typography;

const LoginPage: React.FC = () => {
    return (
        <main className="auth-container">

            {/* Left visual section */}
            <section className="auth-visual">
                <div className="auth-orb auth-orb-one" />
                <div className="auth-orb auth-orb-two" />

                <div className="auth-brand">
                    <div className="auth-brand-heading">
                        <ClinicLogo />
                        <span className="brand-name">{clinicConfig.clinicName}</span>
                    </div>
                    <span className="brand-tagline">
                        {clinicConfig.branding.tagline}
                    </span>
                </div>

                <div className="auth-visual-content">
                    <span className="auth-eyebrow">
                        SMARTER CLINIC MANAGEMENT
                    </span>

                    <h1>
                        Better Care.
                        <br />
                        Smarter <span>Management.</span>
                    </h1>

                    <p>
                        Manage your clinic operations, patients,
                        appointments and healthcare services
                        through one simple platform.
                    </p>

                    <div className="auth-feature">
                        <span className="feature-dot" />
                        Secure and centralized clinic management
                    </div>

                    <div className="auth-feature">
                        <span className="feature-dot" />
                        Simplified patient management
                    </div>
                </div>

                <div className="auth-visual-footer">
                    Empowered by Innovation.
                </div>
            </section>

            {/* Right authentication section */}
            <section className="auth-content">

                <div className="auth-mobile-brand">
                    <ClinicLogo />
                    <span>{clinicConfig.clinicName}</span>
                </div>

                <div className="auth-form-wrapper">

                    <div className="auth-heading">
                        <span className="auth-welcome">
                            WELCOME BACK
                        </span>

                        <Title level={2} className="auth-title">
                            Sign in to your account
                        </Title>

                        <Text className="auth-subtitle">
                            Enter your credentials to continue.
                        </Text>
                    </div>

                    <Card
                        bordered={false}
                        className="auth-card"
                    >
                        <LoginForm />

                        <div className="auth-form-footer">
                            <Text type="secondary">
                                New to the clinic?
                            </Text>
                            <Link to="/register" className="auth-link">
                                Sign up with a clinic link
                            </Link>
                        </div>
                    </Card>

                    <footer className="auth-page-footer">
                        © {new Date().getFullYear()} Cap Tec Innovations.
                        All rights reserved.
                    </footer>

                </div>
            </section>
        </main>
    );
};

export default LoginPage;
