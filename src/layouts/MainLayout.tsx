import React, { useState } from "react";
import { Layout, Menu, Button, Avatar, Typography, message, Select } from "antd";

import {
    DashboardOutlined,
    UserOutlined,
    TeamOutlined,
    CalendarOutlined,
    DollarOutlined,
    SettingOutlined,
    MenuFoldOutlined,
    MenuUnfoldOutlined,
    LogoutOutlined,
} from "@ant-design/icons";

import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { clinicConfig } from "../config/clinic.config";
import { defaultModules } from "../config/modules.config";
import { useStaffAccess } from "../hooks/useStaffAccess";
import { useAuth } from "../contexts/AuthContext";
import ClinicLogo from "../components/ClinicLogo";

const { Header, Sider, Content } = Layout;
const { Text } = Typography;

const MainLayout: React.FC = () => {
    const [collapsed, setCollapsed] = useState(false);
    const { profile, clinics, selectClinic, can } = useStaffAccess();
    const clinicName = clinicConfig.clinicName;
    const { logout } = useAuth();

    const navigate = useNavigate();
    const location = useLocation();

    const handleLogout = async () => {
        try {
            await logout();
            navigate("/login", { replace: true });
        } catch (error) {
            message.error(error instanceof Error ? error.message : "Unable to sign out.");
        }
    };

    const menuItems = [
        {
            key: "/dashboard",
            icon: <DashboardOutlined />,
            label: "Dashboard",
            enabled: defaultModules.dashboard && can("dashboard.view"),
        },
        {
            key: "/patients",
            icon: <UserOutlined />,
            label: clinicConfig.terminology.patient + "s",
            enabled: defaultModules.patients && can("patients.view"),
        },
        {
            key: "/doctors",
            icon: <TeamOutlined />,
            label: clinicConfig.terminology.practitioner + "s",
            enabled: defaultModules.doctors && can("doctors.view"),
        },
        {
            key: "/appointments",
            icon: <CalendarOutlined />,
            label: "Appointments",
            enabled: defaultModules.appointments && can("appointments.view"),
        },
        {
            key: "/billing",
            icon: <DollarOutlined />,
            label: "Billing",
            enabled: defaultModules.billing && can("billing.view"),
        },
        {
            key: "/settings",
            icon: <SettingOutlined />,
            label: "Settings",
            enabled: defaultModules.settings && can("settings.view"),
        },
    ];

    return (
        <Layout className="app-layout">
            <Sider
                trigger={null}
                collapsible
                collapsed={collapsed}
                width={250}
                className="app-sidebar"
            >
                <div className="sidebar-brand">
                    <ClinicLogo />

                    {!collapsed && (
                        <div>
                            <div className="brand-title">{clinicName}</div>
                            <div className="brand-subtitle">Management System</div>
                        </div>
                    )}
                </div>

                <div className="sidebar-section-label">
                    {!collapsed && "MAIN MENU"}
                </div>

                <Menu
                    theme="dark"
                    mode="inline"
                    selectedKeys={[`/${location.pathname.split("/")[1]}`]}
                    items={menuItems
                        .filter((item) => item.enabled)
                        .map(({ key, icon, label }) => ({
                            key,
                            icon,
                            label,
                        }))}
                    onClick={({ key }) => navigate(key)}
                />

                <div className="sidebar-footer">
                    {!collapsed && "Powered by Cap Tec Innovations"}
                </div>
            </Sider>

            <Layout>
                <Header className="app-header">
                    <div className="header-left">
                        <Button
                            type="text"
                            icon={
                                collapsed
                                    ? <MenuUnfoldOutlined />
                                    : <MenuFoldOutlined />
                            }
                            onClick={() => setCollapsed(!collapsed)}
                        />

                        <ClinicLogo className="header-clinic-logo" />
                        <Text strong className="header-clinic-name">
                            {clinicName}
                        </Text>
                        {clinics.length > 1 && (
                            <Select
                                aria-label="Select clinic"
                                placeholder="Select clinic"
                                value={profile?.clinic_id}
                                onChange={selectClinic}
                                options={clinics.map((clinic) => ({ value: clinic.id, label: clinic.name }))}
                                style={{ minWidth: 180 }}
                            />
                        )}
                    </div>

                    <div className="header-right">
                        <Avatar
                            icon={<UserOutlined />}
                            style={{ backgroundColor: "#2563EB" }}
                        />

                        <div className="user-info">
                            <Text strong>{profile?.full_name || "Staff"}</Text>
                            <Text type="secondary">{profile?.role_name || profile?.role || "No staff access"}</Text>
                        </div>
                        <Button type="text" icon={<LogoutOutlined />} onClick={() => void handleLogout()}>
                            Sign out
                        </Button>
                    </div>
                </Header>

                <Content className="app-content">
                    <Outlet />
                </Content>
            </Layout>
        </Layout>
    );
};

export default MainLayout;