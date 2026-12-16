import React from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  Outlet,
} from "react-router-dom";

import MainLayout from "../layouts/MainLayout";
import AuthLayout from "../layouts/AuthLayout";

import LiveDashboardPage from "../modules/dashboard/pages/LiveDashboardPage";
import PatientsPage from "../modules/patients/pages/PatientsPage";
import DoctorsPage from "../modules/doctors/pages/DoctorsPage";
import AppointmentsPage from "../modules/appointments/pages/AppointmentsPage";
import BillingPage from "../modules/billing/pages/BillingPage";
import SettingsPage from "../modules/settings/pages/SettingsPage";
import ProtectedRoute from "../components/auth/ProtectedRoute";
import { useAuth } from "../contexts/AuthContext";
import LoginPage from "../modules/auth/pages/LoginPage";
import SetPasswordPage from "../modules/auth/pages/SetPasswordPage";
import PermissionRoute, { AccessLanding } from "../components/auth/PermissionRoute";

const GuestRoute: React.FC = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return <div>Loading application...</div>;
  }

  if (user) {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
};

const AppRouter: React.FC = () => {
  return (
    <BrowserRouter>
      <Routes>
        {/* Protected application routes */}
        <Route element={<ProtectedRoute />}>
          <Route element={<MainLayout />}>
            <Route element={<PermissionRoute permission="dashboard.view" />}><Route path="/dashboard" element={<LiveDashboardPage />} /></Route>
            <Route element={<PermissionRoute permission="patients.view" create="patients.create" />}><Route path="/patients/*" element={<PatientsPage />} /></Route>
            <Route element={<PermissionRoute permission="doctors.view" create="doctors.create" />}><Route path="/doctors/*" element={<DoctorsPage />} /></Route>
            <Route element={<PermissionRoute permission="appointments.view" create="appointments.create" />}><Route path="/appointments/*" element={<AppointmentsPage />} /></Route>
            <Route element={<PermissionRoute permission="billing.view" create="billing.create" />}><Route path="/billing/*" element={<BillingPage />} /></Route>
            <Route element={<PermissionRoute permission="settings.view" />}><Route path="/settings/*" element={<SettingsPage />} /></Route>
            <Route path="/" element={<AccessLanding />} />
          </Route>
        </Route>

        <Route path="/set-password" element={<SetPasswordPage />} />

        {/* Guest authentication routes */}
        <Route element={<GuestRoute />}>
          <Route element={<AuthLayout />}>
            <Route path="/login" element={<LoginPage />} />
          </Route>
        </Route>

        {/* Unknown routes */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
};

export default AppRouter;
