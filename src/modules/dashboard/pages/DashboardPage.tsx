
import React from "react";
import {
  Row,
  Col,
  Card,
  Statistic,
  Typography,
  Table,
  Tag,
  Button,
  Space,
  Progress,
  Avatar,
  Divider,
  Alert,
} from "antd";

import {
  TeamOutlined,
  CalendarOutlined,
  DollarOutlined,
  ArrowUpOutlined,
  PlusOutlined,
  ClockCircleOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  FileTextOutlined,
  MedicineBoxOutlined,
  UserAddOutlined,
  WalletOutlined,
  RightOutlined,
  BellOutlined,
} from "@ant-design/icons";

import { useNavigate } from "react-router-dom";
import dayjs from "dayjs";

import "./dashboard.css";

const { Title, Text } = Typography;

const appointments = [
  {
    id: "APT001",
    patient: "John Silva",
    doctor: "Dr. Perera",
    service: "General Consultation",
    time: "09:00 AM",
    status: "CONFIRMED",
    color: "#2563EB",
    initials: "JS",
  },
  {
    id: "APT002",
    patient: "Nimal Fernando",
    doctor: "Dr. Kumar",
    service: "Medical Consultation",
    time: "10:30 AM",
    status: "PENDING",
    color: "#D97706",
    initials: "NF",
  },
  {
    id: "APT003",
    patient: "Sarah Peris",
    doctor: "Dr. Perera",
    service: "Follow-up",
    time: "11:00 AM",
    status: "COMPLETED",
    color: "#16A34A",
    initials: "SP",
  },
  {
    id: "APT004",
    patient: "Amal Jayasinghe",
    doctor: "Dr. Kumar",
    service: "General Consultation",
    time: "01:30 PM",
    status: "CONFIRMED",
    color: "#2563EB",
    initials: "AJ",
  },
  {
    id: "APT005",
    patient: "Kavindi Silva",
    doctor: "Dr. Perera",
    service: "Follow-up",
    time: "03:00 PM",
    status: "CANCELLED",
    color: "#DC2626",
    initials: "KS",
  },
];

const weeklyRevenue = [
  { day: "Mon", amount: 42000 },
  { day: "Tue", amount: 58000 },
  { day: "Wed", amount: 35000 },
  { day: "Thu", amount: 68000 },
  { day: "Fri", amount: 52000 },
  { day: "Sat", amount: 78000 },
  { day: "Sun", amount: 48000 },
];

const doctors = [
  {
    name: "Dr. Perera",
    specialty: "General Physician",
    status: "AVAILABLE",
    appointments: 8,
    initials: "DP",
    color: "#2563EB",
  },
  {
    name: "Dr. Kumar",
    specialty: "Consultant Physician",
    status: "BUSY",
    appointments: 6,
    initials: "DK",
    color: "#7C3AED",
  },
  {
    name: "Dr. Fernando",
    specialty: "Specialist",
    status: "UNAVAILABLE",
    appointments: 4,
    initials: "DF",
    color: "#EA580C",
  },
];

const activities = [
  {
    title: "New patient registered",
    description: "Kavindi Silva was added to the patient directory.",
    time: "10 minutes ago",
    icon: <UserAddOutlined />,
    color: "#2563EB",
  },
  {
    title: "Appointment completed",
    description: "Sarah Peris completed a consultation with Dr. Perera.",
    time: "35 minutes ago",
    icon: <CheckCircleOutlined />,
    color: "#16A34A",
  },
  {
    title: "Payment received",
    description: "Invoice INV-1025 payment received.",
    time: "1 hour ago",
    icon: <WalletOutlined />,
    color: "#7C3AED",
  },
];

const formatCurrency = (amount: number) =>
  `LKR ${amount.toLocaleString("en-LK")}`;

const DashboardPage: React.FC = () => {
  const navigate = useNavigate();

  const maxRevenue = Math.max(
    ...weeklyRevenue.map((item) => item.amount)
  );

  const appointmentColumns = [
    {
      title: "Patient",
      key: "patient",
      render: (_: unknown, record: (typeof appointments)[number]) => (
        <Space>
          <Avatar
            style={{
              backgroundColor: `${record.color}18`,
              color: record.color,
            }}
          >
            {record.initials}
          </Avatar>
          <div>
            <Text strong>{record.patient}</Text>
            <br />
            <Text type="secondary" className="table-subtitle">
              {record.id}
            </Text>
          </div>
        </Space>
      ),
    },
    {
      title: "Doctor",
      dataIndex: "doctor",
      key: "doctor",
    },
    {
      title: "Service",
      dataIndex: "service",
      key: "service",
    },
    {
      title: "Time",
      dataIndex: "time",
      key: "time",
    },
    {
      title: "Status",
      dataIndex: "status",
      key: "status",
      render: (status: string) => {
        const statusMap: Record<
          string,
          { color: string; label: string }
        > = {
          CONFIRMED: { color: "blue", label: "Confirmed" },
          PENDING: { color: "orange", label: "Pending" },
          COMPLETED: { color: "green", label: "Completed" },
          CANCELLED: { color: "red", label: "Cancelled" },
        };

        return (
          <Tag color={statusMap[status]?.color || "default"}>
            {statusMap[status]?.label || status}
          </Tag>
        );
      },
    },
  ];

  return (
    <div className="dashboard-page legacy-dashboard">
      <Alert
        message="Demo dashboard: all statistics, appointments, and activities shown are sample data."
        type="info"
        showIcon
        style={{ marginBottom: 20 }}
      />
      {/* Header */}
      <div className="dashboard-header">
        <div>
          <Text className="dashboard-eyebrow">
            CLINIC OVERVIEW
          </Text>

          <Title level={2}>Dashboard</Title>

          <Text type="secondary">
            Welcome back! Here's what's happening at your clinic today.
          </Text>

          <div className="dashboard-date">
            <CalendarOutlined />
            <Text type="secondary">
              {dayjs().format("dddd, DD MMMM YYYY")}
            </Text>
          </div>
        </div>

        <Space wrap>
          <Button
            icon={<UserAddOutlined />}
            onClick={() => navigate("/patients/new")}
          >
            Add Patient
          </Button>

          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => navigate("/appointments/new")}
          >
            New Appointment
          </Button>
        </Space>
      </div>

      {/* Main Statistics */}
      <Row gutter={[16, 16]} className="dashboard-stats">
        <Col xs={24} sm={12} xl={6}>
          <Card className="overview-card patients-card">
            <div className="stat-top">
              <div>
                <Text type="secondary">Total Patients</Text>
                <Statistic value={1250} />
              </div>
              <div className="stat-icon blue-icon">
                <TeamOutlined />
              </div>
            </div>
            <div className="stat-footer">
              <span className="positive-change">
                <ArrowUpOutlined /> 12.5%
              </span>
              <Text type="secondary">vs last month</Text>
            </div>
          </Card>
        </Col>

        <Col xs={24} sm={12} xl={6}>
          <Card className="overview-card doctors-card">
            <div className="stat-top">
              <div>
                <Text type="secondary">Active Doctors</Text>
                <Statistic value={12} />
              </div>
              <div className="stat-icon purple-icon">
                <MedicineBoxOutlined />
              </div>
            </div>
            <div className="stat-footer">
              <span className="positive-change">
                <ArrowUpOutlined /> 2
              </span>
              <Text type="secondary">new this month</Text>
            </div>
          </Card>
        </Col>

        <Col xs={24} sm={12} xl={6}>
          <Card className="overview-card appointments-card">
            <div className="stat-top">
              <div>
                <Text type="secondary">Today's Appointments</Text>
                <Statistic value={28} />
              </div>
              <div className="stat-icon orange-icon">
                <CalendarOutlined />
              </div>
            </div>
            <div className="stat-footer">
              <span className="positive-change">
                <ArrowUpOutlined /> 8.2%
              </span>
              <Text type="secondary">vs yesterday</Text>
            </div>
          </Card>
        </Col>

        <Col xs={24} sm={12} xl={6}>
          <Card className="overview-card revenue-card">
            <div className="stat-top">
              <div>
                <Text type="secondary">Today's Revenue</Text>
                <Statistic
                  value={78500}
                  prefix="LKR"
                  precision={2}
                  valueStyle={{ fontSize: 25 }}
                />
              </div>
              <div className="stat-icon green-icon">
                <DollarOutlined />
              </div>
            </div>
            <div className="stat-footer">
              <span className="positive-change">
                <ArrowUpOutlined /> 18.4%
              </span>
              <Text type="secondary">vs yesterday</Text>
            </div>
          </Card>
        </Col>
      </Row>

      {/* Secondary Statistics */}
      <Row gutter={[16, 16]} className="dashboard-secondary-stats">
        <Col xs={12} md={6}>
          <Card className="mini-stat-card">
            <Space>
              <ClockCircleOutlined className="mini-icon orange-text" />
              <div>
                <Text type="secondary">Pending</Text>
                <Title level={4}>5</Title>
              </div>
            </Space>
          </Card>
        </Col>

        <Col xs={12} md={6}>
          <Card className="mini-stat-card">
            <Space>
              <CheckCircleOutlined className="mini-icon green-text" />
              <div>
                <Text type="secondary">Completed</Text>
                <Title level={4}>15</Title>
              </div>
            </Space>
          </Card>
        </Col>

        <Col xs={12} md={6}>
          <Card className="mini-stat-card">
            <Space>
              <CloseCircleOutlined className="mini-icon red-text" />
              <div>
                <Text type="secondary">Cancelled</Text>
                <Title level={4}>2</Title>
              </div>
            </Space>
          </Card>
        </Col>

        <Col xs={12} md={6}>
          <Card className="mini-stat-card">
            <Space>
              <UserAddOutlined className="mini-icon blue-text" />
              <div>
                <Text type="secondary">New Patients</Text>
                <Title level={4}>8</Title>
              </div>
            </Space>
          </Card>
        </Col>
      </Row>

      {/* Analytics */}
      <Row gutter={[16, 16]} className="dashboard-section">
        <Col xs={24} lg={15}>
          <Card
            className="dashboard-panel revenue-panel"
            title="Revenue Overview"
            extra={<Tag color="blue">This Week</Tag>}
          >
            <div className="chart-summary">
              <div>
                <Text type="secondary">Total Revenue</Text>
                <Title level={2}>{formatCurrency(381000)}</Title>
                <Text className="positive-change">
                  <ArrowUpOutlined /> 14.8% compared to last week
                </Text>
              </div>
              <div className="chart-total-icon">
                <DollarOutlined />
              </div>
            </div>

            <div className="revenue-chart">
              {weeklyRevenue.map((item) => (
                <div className="revenue-bar-column" key={item.day}>
                  <Text className="bar-value">
                    {Math.round(item.amount / 1000)}k
                  </Text>
                  <div className="revenue-bar-track">
                    <div
                      className={`revenue-bar ${
                        item.day === "Sat" ? "highlight-bar" : ""
                      }`}
                      style={{
                        height: `${(item.amount / maxRevenue) * 100}%`,
                      }}
                    />
                  </div>
                  <Text type="secondary">{item.day}</Text>
                </div>
              ))}
            </div>
          </Card>
        </Col>

        <Col xs={24} lg={9}>
          <Card
            className="dashboard-panel"
            title="Appointment Overview"
            extra={<Tag color="purple">Today</Tag>}
          >
            <div className="appointment-progress">
              <div className="progress-number">
                <Title level={2}>28</Title>
                <Text type="secondary">Total Appointments</Text>
              </div>

              <Progress
                type="circle"
                percent={54}
                strokeColor="#2563EB"
                trailColor="#E2E8F0"
                format={() => "54%"}
                width={125}
              />
            </div>

            <Divider />

            <div className="status-row">
              <span><span className="status-dot dot-blue" /> Confirmed</span>
              <Text strong>6</Text>
            </div>

            <div className="status-row">
              <span><span className="status-dot dot-orange" /> Pending</span>
              <Text strong>5</Text>
            </div>

            <div className="status-row">
              <span><span className="status-dot dot-green" /> Completed</span>
              <Text strong>15</Text>
            </div>

            <div className="status-row">
              <span><span className="status-dot dot-red" /> Cancelled</span>
              <Text strong>2</Text>
            </div>
          </Card>
        </Col>
      </Row>

      {/* Appointments */}
      <Card
        className="dashboard-panel appointments-panel"
        title={
          <div>
            <Title level={4}>Today's Appointments</Title>
            <Text type="secondary">
              Your clinic's daily appointment schedule
            </Text>
          </div>
        }
        extra={
          <Button
            type="link"
            onClick={() => navigate("/appointments")}
          >
            View All <RightOutlined />
          </Button>
        }
      >
        <Table
          bordered
          rowKey="id"
          columns={appointmentColumns}
          dataSource={appointments}
          pagination={false}
          scroll={{ x: 850 }}
        />
      </Card>

      {/* Bottom Information */}
      <Row gutter={[16, 16]} className="dashboard-section bottom-section">
        <Col xs={24} lg={12}>
          <Card
            className="dashboard-panel"
            title="Doctor Availability"
            extra={
              <Button
                type="link"
                onClick={() => navigate("/doctors")}
              >
                View All
              </Button>
            }
          >
            {doctors.map((doctor) => (
              <div className="doctor-item" key={doctor.name}>
                <Space>
                  <Avatar
                    style={{
                      backgroundColor: `${doctor.color}18`,
                      color: doctor.color,
                    }}
                  >
                    {doctor.initials}
                  </Avatar>
                  <div>
                    <Text strong>{doctor.name}</Text>
                    <br />
                    <Text type="secondary" className="table-subtitle">
                      {doctor.specialty}
                    </Text>
                  </div>
                </Space>

                <div className="doctor-status">
                  <Text type="secondary">
                    {doctor.appointments} appointments
                  </Text>
                  <br />
                  <Tag
                    color={
                      doctor.status === "AVAILABLE"
                        ? "success"
                        : doctor.status === "BUSY"
                        ? "processing"
                        : "default"
                    }
                  >
                    {doctor.status}
                  </Tag>
                </div>
              </div>
            ))}
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card
            className="dashboard-panel"
            title="Recent Activities"
            extra={<BellOutlined className="activity-header-icon" />}
          >
            {activities.map((activity) => (
              <div className="activity-item" key={activity.title}>
                <div
                  className="activity-icon"
                  style={{
                    backgroundColor: `${activity.color}18`,
                    color: activity.color,
                  }}
                >
                  {activity.icon}
                </div>

                <div className="activity-content">
                  <Text strong>{activity.title}</Text>
                  <br />
                  <Text type="secondary">
                    {activity.description}
                  </Text>
                  <br />
                  <Text className="activity-time">
                    {activity.time}
                  </Text>
                </div>
              </div>
            ))}
          </Card>
        </Col>
      </Row>

      {/* Quick Actions */}
      <Card className="quick-actions-panel">
        <div className="quick-actions-heading">
          <div>
            <Title level={4}>Quick Actions</Title>
            <Text type="secondary">
              Frequently used clinic operations
            </Text>
          </div>
        </div>

        <Row gutter={[12, 12]}>
          <Col xs={12} sm={6}>
            <Button
              block
              className="quick-action-button"
              icon={<UserAddOutlined />}
              onClick={() => navigate("/patients/new")}
            >
              Register Patient
            </Button>
          </Col>

          <Col xs={12} sm={6}>
            <Button
              block
              className="quick-action-button"
              icon={<CalendarOutlined />}
              onClick={() => navigate("/appointments/new")}
            >
              Add Appointment
            </Button>
          </Col>

          <Col xs={12} sm={6}>
            <Button
              block
              className="quick-action-button"
              icon={<MedicineBoxOutlined />}
              onClick={() => navigate("/doctors/new")}
            >
              Add Doctor
            </Button>
          </Col>

          <Col xs={12} sm={6}>
            <Button
              block
              className="quick-action-button"
              icon={<FileTextOutlined />}
              onClick={() => navigate("/billing")}
            >
              Create Invoice
            </Button>
          </Col>
        </Row>
      </Card>
    </div>
  );
};

export default DashboardPage;
