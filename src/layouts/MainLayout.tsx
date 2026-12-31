import React, { useEffect, useState } from "react";
import { Layout, Menu, Button, Avatar, Drawer, Grid, Typography, message, Select } from "antd";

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
    MedicineBoxOutlined,
    MenuOutlined,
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
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const screens = Grid.useBreakpoint();
    const mobile = !screens.lg;
    const { profile, clinics, selectClinic, can } = useStaffAccess();
    const clinicName = clinicConfig.clinicName;
    const { logout } = useAuth();

    const navigate = useNavigate();
    const location = useLocation();
    useEffect(() => {
        setMobileMenuOpen(false);
    }, [mobile, location.pathname, profile?.clinic_id]);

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
            key: "/doctor-availability",
            icon: <MedicineBoxOutlined />,
            label: "Doctor Availability",
            enabled: profile?.role === "administrator" || profile?.role === "doctor",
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
    const mobilePriority = profile?.role === "administrator"
        ? ["/dashboard", "/doctor-availability", "/appointments", "/patients"]
        : profile?.role === "doctor"
            ? ["/dashboard", "/doctor-availability", "/appointments", "/doctors"]
            : ["/dashboard", "/patients", "/appointments", "/billing"];
    const mobileNavigationItems = menuItems
        .filter((item) => item.enabled && mobilePriority.includes(item.key))
        .sort((left, right) => mobilePriority.indexOf(left.key) - mobilePriority.indexOf(right.key));

    const navigationExpanded = mobile || !collapsed;
    const navigation = <>
        <div className="sidebar-brand">
            <ClinicLogo />
            {navigationExpanded && <div>
                <div className="brand-title">{clinicName}</div>
                <div className="brand-subtitle">Management System</div>
            </div>}
        </div>
        <div className="sidebar-section-label">{navigationExpanded && "MAIN MENU"}</div>
        <Menu theme="dark" mode="inline" inlineCollapsed={!navigationExpanded}
            selectedKeys={[`/${location.pathname.split("/")[1]}`]}
            items={menuItems.filter((item) => item.enabled).map(({ key, icon, label }) => ({ key, icon, label }))}
            onClick={({ key }) => { setMobileMenuOpen(false); navigate(key); }} />
        <div className="sidebar-footer">{navigationExpanded && "Powered by Cap Tec Innovations"}</div>
    </>;

    return (
        <Layout className="app-layout">
            {!mobile && <Sider
                trigger={null}
                collapsible
                collapsed={collapsed}
                width={250}
                className="app-sidebar app-desktop-navigation"
                id="desktop-clinic-navigation"
            >
                {navigation}
            </Sider>}
            {mobile && <Drawer title="Clinic navigation" placement="left" width="min(280px, 88vw)"
                className="app-mobile-navigation" bodyStyle={{ padding: 0 }} visible={mobileMenuOpen}
                onClose={() => setMobileMenuOpen(false)}>
                <div className="app-sidebar app-mobile-sidebar" id="mobile-clinic-navigation">{navigation}</div>
            </Drawer>}

            <Layout>
                <Header className="app-header">
                    <div className="header-left">
                        <Button
                            type="text"
                            aria-label={mobile ? "Open navigation" : collapsed ? "Expand navigation" : "Collapse navigation"}
                            aria-expanded={mobile ? mobileMenuOpen : !collapsed}
                            aria-controls={mobile ? "mobile-clinic-navigation" : "desktop-clinic-navigation"}
                            icon={
                                mobile ? <MenuOutlined /> : collapsed
                                    ? <MenuUnfoldOutlined />
                                    : <MenuFoldOutlined />
                            }
                            onClick={() => mobile ? setMobileMenuOpen(true) : setCollapsed(!collapsed)}
                        />

                        <ClinicLogo className="header-clinic-logo" />
                        <Text strong className="header-clinic-name">
                            {clinicName}
                        </Text>
                    </div>
                    {clinics.length > 1 && (
                        <Select
                            className="header-clinic-select"
                            aria-label="Select clinic"
                            placeholder="Select clinic"
                            value={profile?.clinic_id}
                            onChange={selectClinic}
                            options={clinics.map((clinic) => ({ value: clinic.id, label: clinic.name }))}
                        />
                    )}

                    <div className="header-right">
                        <Avatar
                            icon={<UserOutlined />}
                            style={{ backgroundColor: "#2563EB" }}
                        />

                        <div className="user-info">
                            <Text strong>{profile?.full_name || "Staff"}</Text>
                            <Text type="secondary">{profile?.role_name || profile?.role || "No staff access"}</Text>
                        </div>
                        <Button type="text" aria-label="Sign out" title="Sign out" icon={<LogoutOutlined />} onClick={() => void handleLogout()}>
                            {!mobile && "Sign out"}
                        </Button>
                    </div>
                </Header>

                <Content className="app-content">
                    <Outlet />
                </Content>
                {mobile && <nav className="app-mobile-bottom-navigation" aria-label="Primary navigation">
                    {mobileNavigationItems.map((item) => {
                        const selected = `/${location.pathname.split("/")[1]}` === item.key;
                        const label = item.key === "/doctor-availability" ? "Availability" : item.label;
                        return <Button
                            key={item.key}
                            type="text"
                            className={selected ? "app-mobile-nav-button selected" : "app-mobile-nav-button"}
                            aria-label={item.label}
                            aria-current={selected ? "page" : undefined}
                            title={item.label}
                            onClick={() => navigate(item.key)}
                        >
                            <span className="app-mobile-nav-icon">{item.icon}</span>
                            <span className="app-mobile-nav-label">{label}</span>
                        </Button>;
                    })}
                    <Button
                        type="text"
                        className="app-mobile-nav-button"
                        aria-label="More navigation"
                        aria-expanded={mobileMenuOpen}
                        onClick={() => setMobileMenuOpen(true)}
                    >
                        <span className="app-mobile-nav-icon"><MenuOutlined /></span>
                        <span className="app-mobile-nav-label">More</span>
                    </Button>
                </nav>}
            </Layout>
        </Layout>
    );
};

export default MainLayout;