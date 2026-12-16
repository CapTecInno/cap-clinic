import dayjs from "dayjs";
import utc from "dayjs/plugin/utc.js";
import timezone from "dayjs/plugin/timezone.js";
import { databaseError } from "./database-error.mjs";

dayjs.extend(utc);
dayjs.extend(timezone);
const activeStatuses = ["scheduled", "confirmed", "checked_in", "in_progress"];

export function registerDashboardRoutes(app) {
  app.get("/api/clinics/:clinicId/dashboard", {
    schema: {
      params: { type: "object", required: ["clinicId"], properties: { clinicId: { type: "string", format: "uuid" } } },
      querystring: {
        type: "object", additionalProperties: false, required: ["date", "timezone"],
        properties: {
          date: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
          timezone: { type: "string", minLength: 1, maxLength: 100 },
        },
      },
    },
  }, async (request, reply) => {
    const { date, timezone: zone } = request.query;
    try {
      new Intl.DateTimeFormat("en", { timeZone: zone });
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return reply.code(400).send({ message: "Choose a valid clinic timezone." });
    }
    const parsed = dayjs(date);
    if (!parsed.isValid() || parsed.format("YYYY-MM-DD") !== date) {
      return reply.code(400).send({ message: "Choose a valid dashboard date." });
    }
    const day = dayjs.tz(date, zone).startOf("day");
    // Re-resolve each calendar boundary so DST changes do not shift midnight.
    const boundary = (offset) => dayjs.tz(day.add(offset, "day").format("YYYY-MM-DD"), zone).toISOString();
    const clinicId = request.params.clinicId;
    const db = request.database;
    const fail = (error) => databaseError(error, reply, request.log, "dashboard");
    const membership = await db.from("clinic_members").select("role")
      .eq("clinic_id", clinicId).eq("user_id", request.userId).maybeSingle();
    if (membership.error) return fail(membership.error);
    if (!membership.data || !["owner", "admin", "doctor", "receptionist"].includes(membership.data.role)) {
      return reply.code(403).send({ message: "You do not have access to this clinic dashboard." });
    }
    if (!["owner", "admin"].includes(membership.data.role)) {
      const access = await db.rpc("clinic_require_permission", { p_clinic_id: clinicId, p_permission: "dashboard.view" });
      if (access.error) return databaseError(access.error, reply, request.log, "access");
    }

    const activityQuery = (offset) => db.from("appointments").select("id, appointment_date, status", { count: "exact" })
      .eq("clinic_id", clinicId).gte("appointment_date", boundary(-6)).lt("appointment_date", boundary(1))
      .order("appointment_date").order("id").range(offset, offset + 999);
    const [patients, doctors, firstPage, schedule] = await Promise.all([
      db.from("patients").select("id", { count: "exact", head: true }).eq("clinic_id", clinicId),
      db.from("doctors").select("id", { count: "exact", head: true }).eq("clinic_id", clinicId),
      activityQuery(0),
      db.from("appointments").select("id, patient_id, doctor_id, appointment_date, status")
        .eq("clinic_id", clinicId).gte("appointment_date", boundary(0)).lt("appointment_date", boundary(1))
        .in("status", activeStatuses).order("appointment_date").order("id").limit(6),
    ]);
    for (const result of [patients, doctors, firstPage, schedule]) {
      if (result.error) return fail(result.error);
    }
    if (patients.count === null || doctors.count === null || firstPage.count === null) {
      request.log.error("Dashboard database counts were not returned");
      return reply.code(502).send({ message: "Dashboard counts are unavailable. Please try again." });
    }
    if (firstPage.count > 10000) {
      return reply.code(422).send({ message: "There are too many visits to summarize this week. Open Appointments to view the schedule." });
    }
    const activity = [...firstPage.data];
    for (let pageNumber = 1; activity.length < firstPage.count && pageNumber < 10; pageNumber++) {
      const page = await activityQuery(activity.length);
      if (page.error) return fail(page.error);
      if (!page.data.length) break;
      activity.push(...page.data);
    }
    if (activity.length !== firstPage.count || new Set(activity.map((item) => item.id)).size !== activity.length) {
      return reply.code(409).send({ message: "The schedule changed while loading. Refresh the dashboard." });
    }
    const week = Array.from({ length: 7 }, (_, index) => ({
      date: day.add(index - 6, "day").format("YYYY-MM-DD"), appointments: 0, completed: 0,
    }));
    const flow = { scheduled: 0, waiting: 0, inConsultation: 0, completed: 0, cancelled: 0, noShow: 0, other: 0 };
    for (const item of activity) {
      const dateKey = dayjs(item.appointment_date).tz(zone).format("YYYY-MM-DD");
      const bucket = week.find((entry) => entry.date === dateKey);
      if (bucket) { bucket.appointments++; if (item.status === "completed") bucket.completed++; }
      if (dateKey !== date) continue;
      switch (item.status) {
        case "scheduled": case "confirmed": flow.scheduled++; break;
        case "checked_in": flow.waiting++; break;
        case "in_progress": flow.inConsultation++; break;
        case "completed": flow.completed++; break;
        case "cancelled": flow.cancelled++; break;
        case "no_show": flow.noShow++; break;
        default: flow.other++;
      }
    }
    const patientIds = [...new Set(schedule.data.map((item) => item.patient_id))];
    const doctorIds = [...new Set(schedule.data.flatMap((item) => item.doctor_id ? [item.doctor_id] : []))];
    const [patientNames, doctorNames] = await Promise.all([
      patientIds.length ? db.from("patients").select("id, full_name, patient_number").eq("clinic_id", clinicId).in("id", patientIds) : { data: [], error: null },
      doctorIds.length ? db.from("doctors").select("id, full_name").eq("clinic_id", clinicId).in("id", doctorIds) : { data: [], error: null },
    ]);
    if (patientNames.error) return fail(patientNames.error);
    if (doctorNames.error) return fail(doctorNames.error);
    return {
      date, patientCount: patients.count, doctorCount: doctors.count, week, flow,
      updatedAt: new Date().toISOString(),
      schedule: schedule.data.map((item) => {
        const patient = patientNames.data.find((entry) => entry.id === item.patient_id);
        return {
          id: item.id, appointment_date: item.appointment_date, status: item.status,
          patient_name: patient?.full_name ?? null, patient_number: patient?.patient_number ?? null,
          doctor_name: doctorNames.data.find((entry) => entry.id === item.doctor_id)?.full_name ?? null,
          doctor_assigned: item.doctor_id !== null,
        };
      }),
    };
  });
}
