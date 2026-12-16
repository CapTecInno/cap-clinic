
import React from "react";
import { Alert, Card, Typography } from "antd";
import { Link, useSearchParams } from "react-router-dom";

import RegisterForm from "../components/RegisterForm";
import { clinicConfig } from "../../../config/clinic.config";
import ClinicLogo from "../../../components/ClinicLogo";
import "./auth.css";

const { Title, Text } = Typography;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const RegisterPage: React.FC = () => {
    const [searchParams] = useSearchParams();
    const clinicId = searchParams.get("clinicId") || "";
    const validClinicLink = uuidPattern.test(clinicId);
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
                        Administrator-reviewed clinic access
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
                                Create an account with your clinic's registration
                                link. Clinic access is granted after administrator review.
                        </Text>
                    </div>

                    <Card
                        bordered={false}
                        className="auth-card"
                    >
                        {validClinicLink
                            ? <RegisterForm clinicId={clinicId} />
                            : <Alert
                                type="info"
                                showIcon
                                message="Registration is by invitation only"
                                description="Please contact your clinic administrator to receive an invitation. Access to clinic information is granted only after your account has been approved."
                            />}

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
