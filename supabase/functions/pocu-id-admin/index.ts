import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const allowedOrigins = new Set(["https://pocubrand.github.io", "http://localhost:3000"]);
const corsHeaders = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowedOrigins.has(origin) ? origin : "https://pocubrand.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});

function json(body: unknown, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function decodePayload(token: string): Record<string, unknown> | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(padded), c => c.charCodeAt(0))));
  } catch {
    return null;
  }
}

async function authenticate(req: Request, origin: string | null) {
  const header = req.headers.get("authorization") ?? "";
  if (!header.startsWith("Bearer ")) return { response: json({ error: "unauthorized" }, 401, origin) };
  const token = header.slice(7);
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return { response: json({ error: "unauthorized" }, 401, origin) };
  if (data.user.app_metadata?.pocu_role !== "admin") {
    return { response: json({ error: "admin_required" }, 403, origin) };
  }
  const claims = decodePayload(token);
  if (claims?.aal !== "aal2") return { response: json({ error: "mfa_required" }, 403, origin) };
  return { user: data.user };
}

async function countRows(table: string, configure?: (query: any) => any) {
  let query = admin.from(table).select("*", { count: "exact", head: true });
  if (configure) query = configure(query);
  const { count, error } = await query;
  if (error) throw error;
  return count ?? 0;
}

async function overview() {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const since = new Date(start.getTime() - 13 * 86400000).toISOString();
  const [totalUsers, verifiedUsers, todayUsers, activeSessions, activeApps, pendingDeletions, recentProfiles, recentLogins, requestRows] = await Promise.all([
    countRows("pocu_id_profiles"),
    countRows("pocu_id_profiles", q => q.eq("email_verified", true)),
    countRows("pocu_id_profiles", q => q.gte("created_at", start.toISOString())),
    countRows("pocu_id_sessions", q => q.is("revoked_at", null)),
    countRows("pocu_id_connected_apps", q => q.is("revoked_at", null)),
    countRows("pocu_id_deletion_requests", q => q.not("status", "in", '("completed","cancelled")')),
    admin.from("pocu_id_profiles").select("created_at").gte("created_at", since).order("created_at", { ascending: true }).limit(2000),
    countRows("pocu_id_login_history", q => q.gte("created_at", since)),
    admin.from("pocu_id_deletion_requests").select("status").limit(1000),
  ]);
  if (recentProfiles.error) throw recentProfiles.error;
  if (requestRows.error) throw requestRows.error;
  const growth = new Map<string, number>();
  for (let i = 13; i >= 0; i--) {
    const day = new Date(start.getTime() - i * 86400000).toISOString().slice(0, 10);
    growth.set(day, 0);
  }
  for (const row of recentProfiles.data ?? []) {
    const day = new Date(row.created_at).toISOString().slice(0, 10);
    if (growth.has(day)) growth.set(day, (growth.get(day) ?? 0) + 1);
  }
  const deletionStatuses: Record<string, number> = {};
  for (const row of requestRows.data ?? []) deletionStatuses[row.status] = (deletionStatuses[row.status] ?? 0) + 1;
  return {
    stats: { totalUsers, verifiedUsers, todayUsers, activeSessions, activeApps, pendingDeletions, recentLogins },
    growth: [...growth].map(([date, users]) => ({ date, users })),
    deletionStatuses,
  };
}

async function listUsers(search: string) {
  let query = admin.from("pocu_id_profiles")
    .select("id,username,display_name,email,email_verified,created_at")
    .order("created_at", { ascending: false }).limit(100);
  const safe = search.replace(/[%(),]/g, " ").trim().slice(0, 80);
  if (safe) query = query.or(`email.ilike.%${safe}%,username.ilike.%${safe}%,display_name.ilike.%${safe}%`);
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

async function listDeletions() {
  const { data, error } = await admin.from("pocu_id_deletion_requests")
    .select("id,user_id,status,requested_at,updated_at,completed_at,failure_code")
    .order("requested_at", { ascending: false }).limit(100);
  if (error) throw error;
  const ids = [...new Set((data ?? []).map(row => row.user_id).filter(Boolean))] as string[];
  let profiles: any[] = [];
  if (ids.length) {
    const result = await admin.from("pocu_id_profiles").select("id,username,display_name,email").in("id", ids);
    if (result.error) throw result.error;
    profiles = result.data ?? [];
  }
  const byId = new Map(profiles.map(profile => [profile.id, profile]));
  return (data ?? []).map(row => ({ ...row, profile: row.user_id ? byId.get(row.user_id) ?? null : null }));
}

async function listAudit() {
  const { data, error } = await admin.from("pocu_id_admin_audit_log")
    .select("id,actor_user_id,target_user_id,action,metadata,created_at")
    .order("created_at", { ascending: false }).limit(50);
  if (error) throw error;
  return data ?? [];
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (origin && !allowedOrigins.has(origin)) return json({ error: "origin_not_allowed" }, 403, origin);
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405, origin);
  try {
    const auth = await authenticate(req, origin);
    if ("response" in auth) return auth.response;
    const body = await req.json().catch(() => ({}));
    switch (body?.action) {
      case "overview": return json(await overview(), 200, origin);
      case "users": return json({ users: await listUsers(typeof body.search === "string" ? body.search : "") }, 200, origin);
      case "deletions": return json({ requests: await listDeletions() }, 200, origin);
      case "audit": return json({ events: await listAudit() }, 200, origin);
      case "update_deletion_status": {
        const requestId = typeof body.request_id === "string" ? body.request_id : "";
        const status = typeof body.status === "string" ? body.status : "";
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
          return json({ error: "invalid_request_id" }, 400, origin);
        }
        const { data, error } = await admin.rpc("pocu_id_admin_update_deletion_status", {
          p_request_id: requestId, p_actor_user_id: auth.user.id, p_status: status,
        });
        if (error) return json({ error: error.message }, 400, origin);
        return json({ result: data?.[0] ?? null }, 200, origin);
      }
      default: return json({ error: "invalid_action" }, 400, origin);
    }
  } catch (error) {
    console.error("Pocu ID admin request failed:", error);
    return json({ error: "internal_error" }, 500, origin);
  }
});
