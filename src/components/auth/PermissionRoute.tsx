import { Alert, Result } from "antd";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useStaffAccess } from "../../hooks/useStaffAccess";
import type { Permission } from "../../config/permissions";
import { defaultModules } from "../../config/modules.config";

export function AccessLanding() {
  const { profile, loading, error, can } = useStaffAccess();
  if (loading) return <div>Checking screen permissions...</div>;
  if (!profile) return <Alert type="error" showIcon message={error || "Select a clinic to continue."} />;
  const routes: { module: keyof typeof defaultModules; path: string; permission: Permission }[] = [
    { module: "dashboard", path: "/dashboard", permission: "dashboard.view" },
    { module: "patients", path: "/patients", permission: "patients.view" },
    { module: "doctors", path: "/doctors", permission: "doctors.view" },
    { module: "appointments", path: "/appointments", permission: "appointments.view" },
    { module: "billing", path: "/billing", permission: "billing.view" },
    { module: "settings", path: "/settings", permission: "settings.view" },
  ];
  const first = routes.find((route) => defaultModules[route.module] && can(route.permission));
  if (first) return <Navigate to={first.path} replace />;
  if (profile.role === "administrator" || profile.role === "doctor") return <Navigate to="/doctor-availability" replace />;
  return <Result status="403" title="No screens assigned" subTitle="Ask a clinic administrator to grant access to your role." />;
}

export default function PermissionRoute({ permission, create }: { permission: Permission; create?: Permission }) {
  const { profile, loading, error, can } = useStaffAccess();
  const { pathname } = useLocation();
  if (loading) return <div>Checking screen permissions...</div>;
  if (!profile) return <Alert type="error" showIcon message={error || "Select a clinic to continue."} />;
  if (!can(permission) || (create && pathname.endsWith("/new") && !can(create))) {
    return <Result status="403" title="Access restricted" subTitle="Your clinic role does not have permission for this screen or action." />;
  }
  return <Outlet />;
}
