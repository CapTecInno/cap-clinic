import { Alert, Typography } from "antd";

export default function ExistingDatabasePage() {
  return <div className="dashboard-page">
    <Typography.Title level={2}>Page unavailable</Typography.Title>
    <Alert
      type="warning"
      showIcon
      message="This page is not yet adapted to your existing clinic database."
      description="It is disabled to avoid incorrect changes to clinic data. The dashboard is available as a read-only preview."
    />
  </div>;
}
