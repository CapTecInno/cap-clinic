import { useEffect, useState } from "react";
import { doctorAvailabilityApi, type DoctorAvailability } from "./doctor-availability.api";

export function useDoctorAvailability(clinicId?: string, doctorId?: string) {
  const [result, setResult] = useState<{ clinicId: string; doctorId?: string; statuses: DoctorAvailability[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    if (!clinicId) { setResult(null); setLoading(false); return () => controller.abort(); }
    setLoading(true);
    void doctorAvailabilityApi.statuses(clinicId, doctorId, controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ clinicId, doctorId, statuses: data.statuses });
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) {
        setResult(null);
        setError(err instanceof Error ? err.message : "Unable to load doctor availability.");
      }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [clinicId, doctorId, revision]);
  useEffect(() => {
    if (!clinicId) return;
    const refresh = () => setRevision((value) => value + 1);
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [clinicId]);
  const statuses = result?.clinicId === clinicId && result?.doctorId === doctorId ? result?.statuses ?? [] : [];
  return { statuses, loading, error };
}
