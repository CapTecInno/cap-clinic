import { useEffect, useState } from "react";
import { Alert, Button, Card, Result, Spin, Typography } from "antd";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../../../contexts/AuthContext";
import { supabase } from "../../../services/supabase/client";
import { useStaffAccess } from "../../../hooks/useStaffAccess";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default function RegisterCompletePage() {
  const { user, loading, logout } = useAuth();
  const { clinics, loading: accessLoading } = useStaffAccess();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const clinicId = searchParams.get("clinicId") || "";
  const [submitting, setSubmitting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const destination = `/register/complete?clinicId=${encodeURIComponent(clinicId)}`;
  const alreadyMember = clinics.some((clinic) => clinic.id === clinicId);
  const handleSignOut = async () => {
    setSigningOut(true);
    setError(null);
    try {
      await logout();
      navigate("/login", { replace: true });
    } catch (signOutError) {
      setError(signOutError instanceof Error ? signOutError.message : "Unable to sign out.");
    } finally {
      setSigningOut(false);
    }
  };

  useEffect(() => {
    if (loading || accessLoading || !user || !uuidPattern.test(clinicId)) return;
    if (alreadyMember) {
      navigate("/", { replace: true });
      return;
    }
    let active = true;
    setSubmitting(true);
    setSubmitted(false);
    setError(null);
    void Promise.resolve(supabase.rpc("clinic_signup_request", { p_clinic_id: clinicId }))
      .then(({ error: requestError }) => {
        if (!active) return;
        if (requestError) throw requestError;
        setSubmitted(true);
      })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : "Unable to submit your clinic access request.");
      })
      .finally(() => {
        if (active) setSubmitting(false);
      });
    return () => { active = false; };
  }, [clinicId, user, loading, accessLoading, alreadyMember, navigate, attempt]);

  return <main className="auth-layout">
    <Card className="auth-page" title="Clinic registration">
      {submitted && error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      {loading || accessLoading || submitting ? <Spin tip={loading || accessLoading ? "Checking your account..." : "Submitting your access request..."} />
        : !uuidPattern.test(clinicId) ? <Alert
          type="error"
          showIcon
          message="Invalid clinic registration link"
          description="Ask your clinic administrator for a new registration link."
        />
        : !user ? <Result
          status="info"
          title="Confirm your email"
          subTitle="Open the confirmation link from your email. If you have already confirmed, sign in to submit your clinic access request."
          extra={<Link to="/login" state={{ returnTo: destination }}>Sign in to continue</Link>}
        />
        : submitted ? <Result
          status="success"
          title="Access request submitted"
          subTitle="Your account is not a clinic member yet. A clinic administrator must review and assign your role. Sign out and sign in again after approval."
          extra={<Button loading={signingOut} onClick={() => void handleSignOut()}>Sign out</Button>}
        />
        : <Result
          status="error"
          title="Unable to submit your request"
          subTitle={error || "Please try again."}
          extra={<Button type="primary" onClick={() => setAttempt((value) => value + 1)}>Retry</Button>}
        />}
      <Typography.Paragraph type="secondary" style={{ textAlign: "center", marginBottom: 0 }}>
        Access is granted only after a clinic administrator approves your request.
      </Typography.Paragraph>
    </Card>
  </main>;
}
