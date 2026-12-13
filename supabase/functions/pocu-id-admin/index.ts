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
type Claims = { aal?: string; sub?: string; iat?: number; amr?: { method?: string; timestamp?: number }[] };
function decodePayload(token: string): Claims | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(padded), c => c.charCodeAt(0))));
  } catch { return null; }
}
async function verifiedUser(req: Request, origin: string | null) {
  const header = req.headers.get("authorization") ?? "";
  if (!header.startsWith("Bearer ")) return { response: json({ error: "unauthorized" }, 401, origin) };
  const token = header.slice(7);
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return { response: json({ error: "unauthorized" }, 401, origin) };
  const claims = decodePayload(token);
  if (!claims || claims.sub !== data.user.id) return { response: json({ error: "unauthorized" }, 401, origin) };
  return { user: data.user, claims };
}
function isRecent(timestamp: number | undefined, seconds: number) {
  return typeof timestamp === "number" && timestamp <= Math.floor(Date.now() / 1000) + 30 &&
    Math.floor(Date.now() / 1000) - timestamp <= seconds;
}
async function authenticateAdmin(req: Request, origin: string | null) {
  const auth = await verifiedUser(req, origin);
  if ("response" in auth) return auth;
  if (auth.user.app_metadata?.pocu_role !== "admin") {
    return { response: json({ error: "admin_required" }, 403, origin) };
  }
  if (auth.claims.aal !== "aal2") {
    return { response: json({ error: "mfa_required" }, 403, origin) };
  }
  return auth;
}
async function requireRecentDeletionAuth(userId: string, claims: Claims, origin: string | null) {
  const { data: hasMfa, error } = await admin.rpc("pocu_id_has_verified_mfa", { p_user_id: userId });
  if (error) throw error;
  if (hasMfa) {
    const totp = claims.amr?.find(item => item.method === "totp");
    if (claims.aal !== "aal2" || !isRecent(totp?.timestamp, 5 * 60)) {
      return json({ error: "reauthentication_required", message: "Подтвердите вход кодом из приложения-аутентификатора и повторите запрос." }, 403, origin);
    }
  } else {
    const recentMethod = claims.amr?.find(item => ["password", "otp", "magiclink", "oauth"].includes(item.method ?? ""));
    if (!isRecent(recentMethod?.timestamp, 10 * 60)) {
      return json({ error: "reauthentication_required", message: "Сначала выйдите и войдите в Pocu ID заново, затем повторите запрос." }, 403, origin);
    }
  }
  return null;
}
async function overview() {
  const today = new Date();
  const start = new Date(today);
  start.setUTCHours(0, 0, 0, 0);
  const since = new Date(start.getTime() - 13 * 86400000);
  const { data, error } = await admin.rpc("pocu_id_admin_overview", {
    p_since: since.toISOString().slice(0, 10),
    p_today: start.toISOString().slice(0, 10),
  });
  if (error) throw error;
  return data;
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
  let profiles: { id: string; username: string; display_name: string | null; email: string | null }[] = [];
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
async function countAvatarObjects(prefix: string, depth = 0): Promise<number> {
  if (depth > 8) throw new Error("Avatar storage folder nesting is too deep");
  let offset = 0;
  let total = 0;
  while (true) {
    const { data, error } = await admin.storage.from("pocu-id-avatars").list(prefix, {
      limit: 1000, offset, sortBy: { column: "name", order: "asc" },
    });
    if (error) throw error;
    const entries = data ?? [];
    for (const entry of entries) {
      if (entry.id === null) total += await countAvatarObjects(`${prefix}/${entry.name}`, depth + 1);
      else total += 1;
    }
    if (entries.length < 1000) break;
    offset += entries.length;
  }
  return total;
}
async function deletionPreflight(requestId: string) {
  const { data: request, error: requestError } = await admin.from("pocu_id_deletion_requests")
    .select("id,user_id,status,requested_at").eq("id", requestId).maybeSingle();
  if (requestError) throw requestError;
  if (!request) return {
    request: { id: requestId, status: "not_found" },
    checks: { accountExists: false, requestInReview: false, authSessionsToRevoke: 0, pocuIdSessionsToRevoke: 0, activeConnectedApps: 0, activePocuMusicConnections: [], pendingAuthorizationCodes: 0, avatarObjects: 0 },
    canProceed: false,
    blockers: ["request_not_found"],
    note: "Запрос не найден. Проверка не изменила данные.",
  };
  if (!request.user_id) return {
    request: { id: request.id, status: request.status },
    checks: { accountExists: false, requestInReview: request.status === "reviewing", authSessionsToRevoke: 0, pocuIdSessionsToRevoke: 0, activeConnectedApps: 0, activePocuMusicConnections: [], pendingAuthorizationCodes: 0, avatarObjects: 0 },
    canProceed: false,
    blockers: ["account_reference_missing"],
    note: "У запроса больше нет связи с аккаунтом. Проверка не изменила данные.",
  };
  const userId = request.user_id;

  const [userResult, sessionsResult, pocuIdSessionsResult, appsResult, codesResult, avatarObjects] = await Promise.all([
    admin.auth.admin.getUserById(userId),
    admin.rpc("pocu_id_security_list_auth_sessions", { p_user_id: userId }),
    admin.from("pocu_id_sessions").select("id", { count: "exact", head: true })
      .eq("user_id", userId).is("revoked_at", null),
    admin.from("pocu_id_connected_apps").select("app_slug,scopes,connected_at,revoked_at")
      .eq("user_id", userId).is("revoked_at", null),
    admin.from("pocu_id_authorization_codes").select("code_hash", { count: "exact", head: true })
      .eq("user_id", userId).is("used_at", null).gt("expires_at", new Date().toISOString()),
    countAvatarObjects(userId),
  ]);
  if (userResult.error && userResult.error.status !== 404) throw userResult.error;
  if (sessionsResult.error) throw sessionsResult.error;
  if (pocuIdSessionsResult.error) throw pocuIdSessionsResult.error;
  if (appsResult.error) throw appsResult.error;
  if (codesResult.error) throw codesResult.error;

  const activeApps = appsResult.data ?? [];
  const musicApps = activeApps.filter(app => /music/i.test(app.app_slug));
  const userExists = !userResult.error && !!userResult.data.user;
  const statusReady = request.status === "reviewing";
  const checks = {
    accountExists: userExists,
    requestInReview: statusReady,
    authSessionsToRevoke: sessionsResult.data?.length ?? 0,
    pocuIdSessionsToRevoke: pocuIdSessionsResult.count ?? 0,
    activeConnectedApps: activeApps.length,
    activePocuMusicConnections: musicApps.map(app => app.app_slug),
    pendingAuthorizationCodes: codesResult.count ?? 0,
    avatarObjects,
  };
  return {
    request: { id: request.id, status: request.status },
    checks,
    canProceed: userExists && statusReady &&
      (sessionsResult.data?.length ?? 0) === 0 &&
      (pocuIdSessionsResult.count ?? 0) === 0 &&
      activeApps.length === 0 &&
      (codesResult.count ?? 0) === 0 &&
      avatarObjects === 0,
    blockers: [
      ...(!userExists ? ["account_not_found"] : []),
      ...(!statusReady ? ["request_must_be_in_review"] : []),
      ...((sessionsResult.data?.length ?? 0) > 0 ? ["auth_sessions_must_be_revoked"] : []),
      ...((pocuIdSessionsResult.count ?? 0) > 0 ? ["pocu_id_sessions_must_be_revoked"] : []),
      ...(activeApps.length > 0 ? ["connected_apps_must_be_revoked"] : []),
      ...(musicApps.length > 0 ? ["pocu_music_handshake_required"] : []),
      ...((codesResult.count ?? 0) > 0 ? ["pending_authorization_codes_must_expire_or_be_revoked"] : []),
      ...(avatarObjects > 0 ? ["avatar_objects_must_be_removed"] : []),
    ],
    note: "Preflight is read-only. No sessions, grants, files, or account records were changed.",
  };
}
async function requestDeletion(userId: string) {
  const { data: existing, error: existingError } = await admin.from("pocu_id_deletion_requests")
    .select("id,status,requested_at").eq("user_id", userId)
    .not("status", "in", '("completed","cancelled")')
    .order("requested_at", { ascending: false }).limit(1).maybeSingle();
  if (existingError) throw existingError;
  if (existing) return existing;
  const now = new Date().toISOString();
  const { error: settingsError } = await admin.from("pocu_id_user_settings")
    .upsert({ user_id: userId, delete_requested_at: now }, { onConflict: "user_id" });
  if (settingsError) throw settingsError;
  const { data: created, error } = await admin.from("pocu_id_deletion_requests")
    .select("id,status,requested_at").eq("user_id", userId)
    .not("status", "in", '("completed","cancelled")')
    .order("requested_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  if (!created) throw new Error("Deletion request was not created");
  // The database trigger creates the audit event in the same transaction as the request.
  return created;
}
async function cancelDeletion(userId: string) {
  const { data, error } = await admin.rpc("pocu_id_cancel_account_deletion", { p_user_id: userId });
  if (error) throw error;
  return { cancelled: data === true };
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (origin && !allowedOrigins.has(origin)) return json({ error: "origin_not_allowed" }, 403, origin);
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405, origin);
  try {
    const body = await req.json().catch(() => ({}));
    const action = body?.action;
    if (action === "request_deletion" || action === "cancel_deletion") {
      const auth = await verifiedUser(req, origin);
      if ("response" in auth) return auth.response;
      const reauth = await requireRecentDeletionAuth(auth.user.id, auth.claims, origin);
      if (reauth) return reauth;
      if (action === "request_deletion") {
        const request = await requestDeletion(auth.user.id);
        return json({ request }, 200, origin);
      }
      return json(await cancelDeletion(auth.user.id), 200, origin);
    }
    const auth = await authenticateAdmin(req, origin);
    if ("response" in auth) return auth.response;
    switch (action) {
      case "overview": return json(await overview(), 200, origin);
      case "users": return json({ users: await listUsers(typeof body.search === "string" ? body.search : "") }, 200, origin);
      case "deletions": return json({ requests: await listDeletions() }, 200, origin);
      case "audit": return json({ events: await listAudit() }, 200, origin);
      case "deletion_preflight": {
        const totp = auth.claims.amr?.find(item => item.method === "totp");
        if (!isRecent(totp?.timestamp, 5 * 60)) {
          return json({ error: "reauthentication_required" }, 403, origin);
        }
        const requestId = typeof body.request_id === "string" ? body.request_id : "";
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
          return json({ error: "invalid_request_id" }, 400, origin);
        }
        return json({ preflight: await deletionPreflight(requestId) }, 200, origin);
      }
      case "update_deletion_status": {
        const totp = auth.claims.amr?.find(item => item.method === "totp");
        if (!isRecent(totp?.timestamp, 5 * 60)) {
          return json({ error: "reauthentication_required" }, 403, origin);
        }
        const requestId = typeof body.request_id === "string" ? body.request_id : "";
        const status = typeof body.status === "string" ? body.status : "";
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
          return json({ error: "invalid_request_id" }, 400, origin);
        }
        const { data, error } = await admin.rpc("pocu_id_admin_update_deletion_status", {
          p_request_id: requestId, p_actor_user_id: auth.user.id, p_status: status,
        });
        if (error) return json({ error: "invalid_status_transition" }, 400, origin);
        return json({ result: data?.[0] ?? null }, 200, origin);
      }
      default: return json({ error: "invalid_action" }, 400, origin);
    }
  } catch (error) {
    console.error("Pocu ID admin request failed:", error);
    return json({ error: "internal_error" }, 500, origin);
  }
});
