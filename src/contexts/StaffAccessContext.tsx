import { useEffect, useState, type ReactNode } from "react";
import { useAuth } from "./AuthContext";
import { supabase } from "../services/supabase/client";
import { accessApi } from "../modules/settings/access.api";
import type { Permission } from "../config/permissions";
import { StaffAccessContext, type StaffProfile, type StaffRole } from "../hooks/useStaffAccess";

type ClinicRole = "owner" | "admin" | "doctor" | "receptionist";

interface Membership {
  clinic_id: string;
  role: ClinicRole;
  clinics: { id: string; name: string } | null;
}


export function StaffAccessProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [access, setAccess] = useState<{ clinicId: string; userId: string; role: StaffRole; role_name?: string; permissions: Permission[]; setupRequired?: boolean } | null>(null);
  const [accessError, setAccessError] = useState<{ clinicId: string; message: string } | null>(null);
  const [accessRevision, setAccessRevision] = useState(0);

  useEffect(() => {
    let active = true;
    setMemberships([]);
    setSelectedId(null);
    setError(null);
    if (authLoading) {
      setLoading(true);
      return () => { active = false; };
    }
    if (!user) {
      setLoading(false);
      return () => { active = false; };
    }

    setLoading(true);
    const load = async () => {
      try {
        const membershipResult = await supabase.from("clinic_members").select("clinic_id, role, clinics(id, name)")
          .eq("user_id", user.id).overrideTypes<Membership[], { merge: false }>();
        if (membershipResult.error) throw new Error(membershipResult.error.message);
        if (membershipResult.data.some((membership) => !membership.clinics)) {
          throw new Error("A clinic membership cannot be loaded. Contact your project administrator.");
        }
        if (!active) return;
        setMemberships(membershipResult.data);
        if (membershipResult.data.length === 0) {
          setError("Your account is not a member of a clinic. Ask a clinic administrator to add you.");
        } else if (membershipResult.data.length === 1) {
          setSelectedId(membershipResult.data[0].clinic_id);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? `Unable to verify clinic access: ${err.message}` : "Unable to verify clinic access.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [authLoading, user]);

  const userId = user?.id;
  useEffect(() => {
    const controller = new AbortController();
    setAccessError(null);
    if (!selectedId || !userId) { setAccess(null); return () => controller.abort(); }
    setAccess((previous) => previous?.clinicId === selectedId && previous.userId === userId ? previous : null);
    void accessApi.me(selectedId, controller.signal).then((result) => {
      if (!controller.signal.aborted) setAccess({ ...result, clinicId: selectedId, userId });
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) {
        setAccess(null);
        setAccessError({ clinicId: selectedId, message: err instanceof Error ? err.message : "Unable to verify screen permissions." });
      }
    });
    return () => controller.abort();
  }, [selectedId, userId, accessRevision]);
  useEffect(() => {
    if (!selectedId || !userId) return;
    const refresh = () => setAccessRevision((value) => value + 1);
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [selectedId, userId]);

  const selected = memberships.find((membership) => membership.clinic_id === selectedId);
  const currentAccess = access?.clinicId === selectedId && access?.userId === userId ? access : null;
  const currentError = accessError?.clinicId === selectedId ? accessError.message : null;
  const profile: StaffProfile | null = user && selected?.clinics && currentAccess ? {
    user_id: user.id,
    full_name: typeof user.user_metadata.full_name === "string" && user.user_metadata.full_name.trim()
      ? user.user_metadata.full_name.trim() : user.email || "Staff",
    role: currentAccess.role,
    role_name: currentAccess.role_name,
    active: true,
    clinic_id: selected.clinic_id,
    clinic_name: selected.clinics.name,
    permissions: currentAccess.permissions,
  } : null;

  return <StaffAccessContext.Provider value={{
    profile, loading: loading || Boolean(selected && !currentAccess && !currentError), error: error || currentError,
    accessSetupRequired: Boolean(currentAccess?.setupRequired),
    can: (permission) => Boolean(profile?.permissions.includes(permission)),
    refreshAccess: () => setAccessRevision((value) => value + 1),
    clinics: memberships.map((membership) => ({ id: membership.clinic_id, name: membership.clinics?.name || "Unavailable" })),
    selectClinic: (id) => {
      if (memberships.some((membership) => membership.clinic_id === id)) setSelectedId(id);
    },
    updateClinicName: (id, updatedName) => {
      setMemberships((current) => current.map((membership) =>
        membership.clinic_id === id && membership.clinics
          ? { ...membership, clinics: { ...membership.clinics, name: updatedName } }
          : membership));
    },
  }}>{children}</StaffAccessContext.Provider>;
}

