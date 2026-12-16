import { supabase } from "./supabase/client";

export async function clinicApi<T>(path: string, signal?: AbortSignal, body?: object): Promise<T> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error(error.message);
  if (!data.session) throw new Error("Sign in to access clinic data.");
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${data.session.access_token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined, signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new Error("Cannot reach the clinic API. Check the connection and restart the development server if needed.");
  }
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("The clinic API is unavailable. Restart the development server or check the API deployment.");
  }
  const result = await response.json();
  if (!response.ok) throw new Error(typeof result.message === "string" ? result.message : "The clinic request failed.");
  return result;
}
