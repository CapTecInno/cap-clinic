
import React from "react";
import { Card, Typography } from "antd";
import { Link } from "react-router-dom";

import RegisterForm from "../components/RegisterForm";
import { clinicConfig } from "../../../config/clinic.config";
import ClinicLogo from "../../../components/ClinicLogo";
import "./auth.css";

const { Title, Text } = Typography;

const RegisterPage: React.FC = () => {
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
                        START YOUR JOURNEY
                    </span>

                    <h1>
                        Your Clinic.
                        <br />
                        <span>One Smart</span>
                        <br />
                        Platform.
                    </h1>

                    <p>
                        Bring your clinic operations together.
                        Create your account and discover a smarter
                        way to manage healthcare services.
                    </p>

                    <div className="auth-feature">
                        <span className="feature-dot" />
                        Simple clinic onboarding
                    </div>

                    <div className="auth-feature">
                        <span className="feature-dot" />
                        Organized patient records
                    </div>
                </div>

                <div className="auth-visual-footer">
                    Empowered by Innovation.
                </div>
            </section>

            {/* Right registration section */}
            <section className="auth-content">

                <div className="auth-mobile-brand">
                    <ClinicLogo />
                    <span>{clinicConfig.clinicName}</span>
                </div>

                <div className="auth-form-wrapper">

                    <div className="auth-heading">
                        <span className="auth-welcome">
                            GET STARTED
                        </span>

                        <Title level={2} className="auth-title">
                            Create your account
                        </Title>

                        <Text className="auth-subtitle">
                            Join {clinicConfig.clinicName} and simplify your
                            clinic management.
                        </Text>
                    </div>

                    <Card
                        bordered={false}
                        className="auth-card"
                    >
                        <RegisterForm />

                        <div className="auth-form-footer">
                            <Text type="secondary">
                                Already have an account?
                            </Text>

                            <Link
                                to="/login"
                                className="auth-link"
                            >
                                Sign in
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

export default RegisterPage;
