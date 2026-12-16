import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function respond(status: number, body: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return respond(405, { error: "Method not allowed" });
  }

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const appUrl = Deno.env.get("APP_URL");
  if (!url || !anonKey || !serviceKey || !appUrl) {
    console.error("Invite function configuration is incomplete");
    return respond(500, { error: "Staff invitations are not configured." });
  }

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return respond(401, { error: "Authentication required." });
  }
  const token = authorization.slice(7);
  const callerClient = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userError } = await callerClient.auth.getUser(token);
  if (userError || !userData.user) {
    return respond(401, { error: "Invalid or expired session." });
  }
  const { data: profile, error: profileError } = await callerClient
    .from("staff_profiles")
    .select("role, active")
    .eq("user_id", userData.user.id)
    .maybeSingle();
  if (profileError) {
    console.error("Could not verify administrator:", profileError.message);
    return respond(500, { error: "Could not verify staff permissions." });
  }
  if (!profile?.active || profile.role !== "administrator") {
    return respond(403, { error: "Administrator access required." });
  }

  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return respond(400, { error: "Invalid request body." });
  }
  if (typeof input !== "object" || input === null) {
    return respond(400, { error: "Invalid request body." });
  }
  const { email, fullName, role } = input as Record<string, unknown>;
  if (
    typeof email !== "string" ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
    typeof fullName !== "string" ||
    !fullName.trim() ||
    (role !== "administrator" && role !== "doctor" && role !== "receptionist")
  ) {
    return respond(400, { error: "A valid email, name, and staff role are required." });
  }

  let redirectTo: string;
  try {
    const parsedUrl = new URL(appUrl);
    if (
      parsedUrl.protocol !== "https:" &&
      !(parsedUrl.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsedUrl.hostname))
    ) {
      throw new Error("APP_URL must use HTTPS outside local development");
    }
    redirectTo = new URL("/set-password", parsedUrl).toString();
  } catch (error) {
    console.error("Invalid APP_URL:", error);
    return respond(500, { error: "Staff invitations are not configured." });
  }

  const adminClient = createClient(url, serviceKey, {
    auth: { persistSession: false },
  });
  const { data: invited, error: inviteError } =
    await adminClient.auth.admin.inviteUserByEmail(email.trim(), {
      redirectTo,
      data: { full_name: fullName.trim() },
    });
  if (inviteError || !invited.user) {
    console.error("Staff invitation failed:", inviteError?.message);
    return respond(400, { error: "Could not invite staff. Check the email and try again." });
  }
  const { error: insertError } = await adminClient.from("staff_profiles").insert({
    user_id: invited.user.id,
    full_name: fullName.trim(),
    role,
  });
  if (insertError) {
    console.error("Staff profile creation failed:", insertError.message);
    return respond(500, {
      error: "The invitation was created, but staff access could not be configured. Contact the project operator.",
    });
  }
  return respond(200, { message: "Invitation sent." });
});
