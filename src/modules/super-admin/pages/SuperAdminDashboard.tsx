
import React from "react";
import {
  Row,
  Col,
  Card,
  Statistic,
  Table,
  Tag,
  Button,
  Typography,
  Space,
  Progress,
  Avatar,
} from "antd";

import {
  BankOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  PlusOutlined,
  ArrowRightOutlined,
  ShopOutlined,
  MedicineBoxOutlined,
  TeamOutlined,
  SettingOutlined,
} from "@ant-design/icons";

import { useNavigate } from "react-router-dom";
import dayjs from "dayjs";
import { clinicConfig } from "../../../config/clinic.config";

import "./super-admin-dashboard.css";

const { Title, Text } = Typography;

interface Clinic {
  id: string;
  name: string;
  clinicType: "WESTERN" | "AYURVEDA";
  email: string;
  registeredDate: string;
  status: "ACTIVE" | "PENDING" | "INACTIVE";
  plan: string;
}

const clinicData: Clinic[] = [
  {
    id: "CL001",
    name: "ABC Medical Centre",
    clinicType: "WESTERN",
    email: "info@abcmedical.lk",
    registeredDate: "2026-12-10",
    status: "ACTIVE",
    plan: "Professional",
  },
  {
    id: "CL002",
    name: "Ayurveda Wellness Centre",
    clinicType: "AYURVEDA",
    email: "hello@ayurveda.lk",
    registeredDate: "2026-12-09",
    status: "ACTIVE",
    plan: "Enterprise",
  },
  {
    id: "CL003",
    name: "City Care Clinic",
    clinicType: "WESTERN",
    email: "admin@citycare.lk",
    registeredDate: "2026-12-08",
    status: "PENDING",
    plan: "Basic",
  },
  {
    id: "CL004",
    name: "Suwasetha Ayurveda",
    clinicType: "AYURVEDA",
    email: "info@suwasetha.lk",
    registeredDate: "2026-12-05",
    status: "INACTIVE",
    plan: "Basic",
  },
];

const getStatusTag = (status: Clinic["status"]) => {
  const statusConfig = {
    ACTIVE: { color: "success", label: "Active" },
    PENDING: { color: "processing", label: "Pending" },
    INACTIVE: { color: "default", label: "Inactive" },
  } as const;

  const config = statusConfig[status];

  return <Tag color={config.color}>{config.label}</Tag>;
};

const SuperAdminDashboard: React.FC = () => {
  const navigate = useNavigate();

  const columns = [
    {
      title: "Clinic",
      dataIndex: "name",
      key: "name",
      render: (_: string, record: Clinic) => (
        <Space>
          <Avatar
            shape="square"
            icon={
              record.clinicType === "AYURVEDA" ? (
                <MedicineBoxOutlined />
              ) : (
                <BankOutlined />
              )
            }
            className={
              record.clinicType === "AYURVEDA"
                ? "clinic-avatar ayurveda-avatar"
                : "clinic-avatar western-avatar"
            }
          />

          <div>
            <Text strong>{record.name}</Text>
            <br />
            <Text type="secondary" className="clinic-email">
              {record.email}
            </Text>
          </div>
        </Space>
      ),
    },
    {
      title: "Clinic Type",
      dataIndex: "clinicType",
      key: "clinicType",
      render: (type: Clinic["clinicType"]) => (
        <Tag color={type === "WESTERN" ? "blue" : "green"}>
          {type === "WESTERN" ? "Western" : "Ayurveda"}
        </Tag>
      ),
    },
    {
      title: "Subscription",
      dataIndex: "plan",
      key: "plan",
    },
    {
      title: "Registered",
      dataIndex: "registeredDate",
      key: "registeredDate",
      render: (date: string) => dayjs(date).format("DD MMM YYYY"),
    },
    {
      title: "Status",
      dataIndex: "status",
      key: "status",
      render: (status: Clinic["status"]) => getStatusTag(status),
    },
    {
      title: "Action",
      key: "action",
      render: (_: unknown, record: Clinic) => (
        <Button
          type="link"
          onClick={() =>
            navigate(`/super-admin/clinics/${record.id}`)
          }
        >
          View <ArrowRightOutlined />
        </Button>
      ),
    },
  ];

  const activeClinics = clinicData.filter(
    (clinic) => clinic.status === "ACTIVE"
  ).length;

  const pendingClinics = clinicData.filter(
    (clinic) => clinic.status === "PENDING"
  ).length;

  const inactiveClinics = clinicData.filter(
    (clinic) => clinic.status === "INACTIVE"
  ).length;

  const westernClinics = clinicData.filter(
    (clinic) => clinic.clinicType === "WESTERN"
  ).length;

  const ayurvedaClinics = clinicData.filter(
    (clinic) => clinic.clinicType === "AYURVEDA"
  ).length;

  return (
    <div className="super-admin-dashboard">
      {/* Page Header */}
      <div className="dashboard-heading">
        <div>
          <Title level={3}>Platform Overview</Title>
          <Text type="secondary">
            Welcome to {clinicConfig.clinicName} administration.
            Manage your clinic customers and platform activity.
          </Text>
        </div>

        <Button
          type="primary"
          icon={<PlusOutlined />}
          size="large"
          onClick={() => navigate("/super-admin/clinics/create")}
        >
          Register New Clinic
        </Button>
      </div>

      {/* Statistics */}
      <Row gutter={[16, 16]} className="dashboard-statistics">
        <Col xs={24} sm={12} xl={6}>
          <Card className="stat-card">
            <Statistic
              title="Total Clinics"
              value={clinicData.length}
              prefix={<BankOutlined />}
            />
            <Text type="secondary">Registered customers</Text>
          </Card>
        </Col>

        <Col xs={24} sm={12} xl={6}>
          <Card className="stat-card">
            <Statistic
              title="Active Clinics"
              value={activeClinics}
              valueStyle={{ color: "#16A34A" }}
              prefix={<CheckCircleOutlined />}
            />
            <Text type="secondary">Currently activated</Text>
          </Card>
        </Col>

        <Col xs={24} sm={12} xl={6}>
          <Card className="stat-card">
            <Statistic
              title="Pending Approvals"
              value={pendingClinics}
              valueStyle={{ color: "#D97706" }}
              prefix={<ClockCircleOutlined />}
            />
            <Text type="secondary">Awaiting activation</Text>
          </Card>
        </Col>

        <Col xs={24} sm={12} xl={6}>
          <Card className="stat-card">
            <Statistic
              title="Inactive Clinics"
              value={inactiveClinics}
              valueStyle={{ color: "#DC2626" }}
              prefix={<CloseCircleOutlined />}
            />
            <Text type="secondary">Currently inactive</Text>
          </Card>
        </Col>
      </Row>

      {/* Clinic Overview */}
      <Row gutter={[16, 16]} className="dashboard-section">
        <Col xs={24} lg={14}>
          <Card
            title="Clinic Distribution"
            className="dashboard-card"
          >
            <div className="distribution-item">
              <div className="distribution-heading">
                <Space>
                  <MedicineBoxOutlined className="western-icon" />
                  <Text strong>Western Clinics</Text>
                </Space>
                <Text strong>{westernClinics}</Text>
              </div>

              <Progress
                percent={
                  clinicData.length
                    ? Math.round(
                        (westernClinics / clinicData.length) * 100
                      )
                    : 0
                }
                showInfo={false}
                strokeColor="#2563EB"
              />
            </div>

            <div className="distribution-item">
              <div className="distribution-heading">
                <Space>
                  <ShopOutlined className="ayurveda-icon" />
                  <Text strong>Ayurveda Clinics</Text>
                </Space>
                <Text strong>{ayurvedaClinics}</Text>
              </div>

              <Progress
                percent={
                  clinicData.length
                    ? Math.round(
                        (ayurvedaClinics / clinicData.length) * 100
                      )
                    : 0
                }
                showInfo={false}
                strokeColor="#16A34A"
              />
            </div>
          </Card>
        </Col>

        <Col xs={24} lg={10}>
          <Card
            title="Platform Quick Actions"
            className="dashboard-card"
          >
            <div className="quick-action-list">
              <Button
                block
                icon={<PlusOutlined />}
                onClick={() =>
                  navigate("/super-admin/clinics/create")
                }
              >
                Register New Clinic
              </Button>

              <Button
                block
                icon={<BankOutlined />}
                onClick={() =>
                  navigate("/super-admin/clinics")
                }
              >
                Manage Clinics
              </Button>

              <Button
                block
                icon={<TeamOutlined />}
                onClick={() =>
                  navigate("/super-admin/users")
                }
              >
                Manage Platform Users
              </Button>

              <Button
                block
                icon={<SettingOutlined />}
                onClick={() =>
                  navigate("/super-admin/settings")
                }
              >
                Platform Settings
              </Button>
            </div>
          </Card>
        </Col>
      </Row>

      {/* Recent Clinics */}
      <Card
        title="Recently Registered Clinics"
        className="dashboard-card recent-clinics-card"
        extra={
          <Button
            type="link"
            onClick={() => navigate("/super-admin/clinics")}
          >
            View All <ArrowRightOutlined />
          </Button>
        }
      >
        <Table<Clinic>
          bordered
          rowKey="id"
          columns={columns}
          dataSource={clinicData}
          pagination={false}
          scroll={{ x: 850 }}
        />
      </Card>

      {/* Footer */}
      <div className="dashboard-footer">
        <Text type="secondary">
          {clinicConfig.clinicName} · Platform Administration ·{" "}
          {dayjs().format("YYYY")}
        </Text>
      </div>
    </div>
  );
};

export default SuperAdminDashboard;
