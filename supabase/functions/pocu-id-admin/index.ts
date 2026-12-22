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
const POCU_ID_ISSUER = "https://pocubrand.github.io/pocu-id/";
const POCU_MUSIC_DELETION_URL = "https://klxfjojwhnxoushohzao.supabase.co/functions/v1/pocu-music-account-deletion";
const POCU_MUSIC_DELETION_AUDIENCE = "pocu-music-account-deletion";

function encodeBase64Url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function createPocuMusicDeletionAssertion(userId: string, requestId: string) {
  const { data: signing, error } = await admin.from("pocu_id_oidc_signing_keys")
    .select("key_id,private_key_pem").eq("key_id", "pocu-id-rs256-1").maybeSingle();
  if (error) throw error;
  if (!signing) throw new Error("pocu_id_signing_key_unavailable");
  const pem = signing.private_key_pem.replace(/-----[^-]+-----/g, "").replace(/\s/g, "");
  const pkcs8 = Uint8Array.from(atob(pem), char => char.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "pkcs8", pkcs8, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"],
  );
  const now = Math.floor(Date.now() / 1000);
  const header = encodeBase64Url(new TextEncoder().encode(JSON.stringify({
    alg: "RS256", typ: "JWT", kid: signing.key_id,
  })));
  const claims = encodeBase64Url(new TextEncoder().encode(JSON.stringify({
    iss: POCU_ID_ISSUER,
    sub: userId,
    aud: POCU_MUSIC_DELETION_AUDIENCE,
    iat: now,
    exp: now + 300,
    jti: requestId,
    request_id: requestId,
    pocu_action: "account_deletion",
  })));
  const input = header + "." + claims;
  const signature = new Uint8Array(await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(input),
  ));
  return input + "." + encodeBase64Url(signature);
}

async function deletePocuMusicAccount(userId: string, requestId: string) {
  const { data: musicConnections, error: connectionsError } = await admin.from("pocu_id_connected_apps")
    .select("id").eq("user_id", userId).ilike("app_slug", "%music%").is("revoked_at", null).limit(10);
  if (connectionsError) throw connectionsError;
  const hadMusicConnection = (musicConnections?.length ?? 0) > 0;
  const assertion = await createPocuMusicDeletionAssertion(userId, requestId);
  const response = await fetch(POCU_MUSIC_DELETION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify({ assertion }),
    signal: AbortSignal.timeout(20000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.result?.deleted !== true) {
    throw new Error("pocu_music_deletion_unconfirmed:" + String(payload?.code ?? response.status));
  }
  if (hadMusicConnection && payload?.result?.linked !== true) {
    throw new Error("pocu_music_identity_not_found");
  }
  const { error } = await admin.from("pocu_id_connected_apps")
    .update({ revoked_at: new Date().toISOString() })
    .eq("user_id", userId).ilike("app_slug", "%music%").is("revoked_at", null);
  if (error) throw error;
  return payload.result as Record<string, unknown>;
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
    .select("id,user_id,execution_target_user_id,status,requested_at,updated_at,completed_at,failure_code")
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

async function listAvatarObjectPaths(prefix: string, depth = 0): Promise<string[]> {
  if (depth > 8) throw new Error("Avatar storage folder nesting is too deep");
  let offset = 0;
  const paths: string[] = [];
  while (true) {
    const { data, error } = await admin.storage.from("pocu-id-avatars").list(prefix, {
      limit: 1000, offset, sortBy: { column: "name", order: "asc" },
    });
    if (error) throw error;
    const entries = data ?? [];
    for (const entry of entries) {
      const path = `${prefix}/${entry.name}`;
      if (entry.id === null) paths.push(...await listAvatarObjectPaths(path, depth + 1));
      else paths.push(path);
    }
    if (entries.length < 1000) break;
    offset += entries.length;
  }
  return paths;
}

async function deletePocuMarketAccount(userId: string, requestId: string) {
  const { error: beginError } = await admin.rpc("pocu_id_market_begin_deletion", {
    p_pocu_subject: userId, p_request_id: requestId,
  });
  if (beginError) throw beginError;

  const { data: fileRows, error: filesError } = await admin.rpc("pocu_id_market_deletion_files", {
    p_pocu_subject: userId, p_request_id: requestId,
  });
  if (filesError) throw filesError;

  const files = Array.isArray(fileRows) ? fileRows as { bucketId?: unknown; objectPath?: unknown }[] : [];
  const byBucket = new Map<string, string[]>();
  for (const file of files) {
    if (file.bucketId !== "market-private" ||
        typeof file.objectPath !== "string" || !file.objectPath || file.objectPath.startsWith("/")) {
      throw new Error("pocu_market_deletion_file_reference_invalid");
    }
    const paths = byBucket.get(file.bucketId) ?? [];
    paths.push(file.objectPath);
    byBucket.set(file.bucketId, paths);
  }

  let storageObjectsRemoved = 0;
  for (const [bucket, paths] of byBucket) {
    for (let offset = 0; offset < paths.length; offset += 100) {
      const batch = paths.slice(offset, offset + 100);
      const { data, error } = await admin.storage.from(bucket).remove(batch);
      if (error) throw error;
      storageObjectsRemoved += data?.length ?? 0;
    }
  }

  const { data: anonymization, error: anonymizationError } = await admin.rpc(
    "pocu_id_anonymize_market_customer",
    { p_pocu_subject: userId, p_request_id: requestId },
  );
  if (anonymizationError) throw anonymizationError;
  return { ...(anonymization as Record<string, unknown>), storageObjectsRemoved };
}

async function prepareDeletion(requestId: string, actorUserId: string) {
  const { data: request, error: requestError } = await admin.from("pocu_id_deletion_requests")
    .select("id,user_id,status").eq("id", requestId).maybeSingle();
  if (requestError) throw requestError;
  if (!request) return { prepared: false, blockers: ["request_not_found"] };
  if (!request.user_id) return { prepared: false, blockers: ["account_reference_missing"] };
  if (request.user_id === actorUserId) return { prepared: false, blockers: ["cannot_prepare_own_account"] };
  if (request.status !== "reviewing" && request.status !== "processing") {
    return { prepared: false, blockers: ["request_must_be_in_review"] };
  }

  // Lock the request into its irreversible phase before revoking sessions or
  // deleting linked-app data. The database row lock serializes this with
  // the user's cancellation RPC, so only one operation can win.
  const { data: processingStarted, error: processingError } = await admin.rpc(
    "pocu_id_start_deletion_processing",
    { p_request_id: requestId },
  );
  if (processingError) throw processingError;
  if (processingStarted !== true) {
    return { prepared: false, blockers: ["deletion_cannot_enter_processing"] };
  }

  const userId = request.user_id;
  const { data: userResult, error: userError } = await admin.auth.admin.getUserById(userId);
  if (userError && userError.status !== 404) throw userError;
  if (!userResult?.user) return { prepared: false, blockers: ["account_not_found"] };

  // A deleting account must lose any Pocu ID / Market administrator privileges
  // immediately, including while already-issued access tokens are still valid.
  if (userResult.user.app_metadata?.pocu_role === "admin") {
    const { error: roleError } = await admin.auth.admin.updateUserById(userId, {
      app_metadata: { ...userResult.user.app_metadata, pocu_role: null },
    });
    if (roleError) throw roleError;
    const { error: roleAuditError } = await admin.from("pocu_id_admin_audit_log").insert({
      actor_user_id: actorUserId,
      target_user_id: userId,
      action: "deletion_admin_role_revoked",
      metadata: { request_id: requestId },
    });
    if (roleAuditError) throw roleAuditError;
  }

  // A completed cleanup for this request is replayed from the audit record.
  // This makes retries safe after the client loses the original response.
  const { data: previousCleanup, error: previousCleanupError } = await admin
    .from("pocu_id_admin_audit_log")
    .select("metadata")
    .eq("target_user_id", userId)
    .eq("action", "deletion_cleanup_prepared")
    .contains("metadata", { request_id: requestId })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (previousCleanupError) throw previousCleanupError;
  if (previousCleanup?.metadata) {
    const cleanup = previousCleanup.metadata as {
      revokedAuthSessions: number;
      revokedPocuIdSessions: number;
      revokedConnectedApps: number;
      invalidatedAuthorizationCodes: number;
      removedAvatarObjects: number;
      preservedPocuMusicConnections: string[];
    };
    let musicDeletion: Record<string, unknown> | null = null;
    try {
      musicDeletion = await deletePocuMusicAccount(userId, requestId);
    } catch (error) {
      console.error("Pocu Music deletion handshake failed", { requestId, error });
      return { prepared: false, blockers: ["pocu_music_deletion_failed"], note: "Pocu Music не подтвердил удаление. Аккаунт Pocu ID пока не удаляется; повторите подготовку после восстановления связи." };
    }
    let marketDeletion: Record<string, unknown>;
    try {
      marketDeletion = await deletePocuMarketAccount(userId, requestId);
    } catch (error) {
      console.error("Pocu Market deletion handshake failed", { requestId, error });
      return { prepared: false, blockers: ["pocu_market_deletion_failed"], note: "Pocu Market не подтвердил анонимизацию. Удаление Pocu ID приостановлено; повторите подготовку после проверки ошибки." };
    }
    const { error: musicAuditError } = await admin.from("pocu_id_admin_audit_log").insert({
      actor_user_id: actorUserId,
      target_user_id: userId,
      action: musicDeletion?.linked === true ? "pocu_music_account_deleted" : "pocu_music_deletion_checked",
      metadata: { request_id: requestId, ...(musicDeletion ?? {}) },
    });
    if (musicAuditError) throw musicAuditError;
    const { error: marketAuditError } = await admin.from("pocu_id_admin_audit_log").insert({
      actor_user_id: actorUserId,
      target_user_id: userId,
      action: "pocu_market_account_anonymized",
      metadata: { request_id: requestId, ...marketDeletion },
    });
    if (marketAuditError) throw marketAuditError;
    const updatedCleanup = { ...cleanup, preservedPocuMusicConnections: [], marketDeletion };
    return {
      prepared: true,
      cleanup: updatedCleanup,
      musicDeletion,
      marketDeletion,
      blockers: [],
      preflight: await deletionPreflight(requestId),
      note: "Pocu ID cleanup, Pocu Music deletion, and Pocu Market anonymization are complete. The Pocu ID account itself has not yet been deleted.",
    };
  }

  const now = new Date().toISOString();
  const { data: activeApps, error: appsError } = await admin.from("pocu_id_connected_apps")
    .select("id,app_slug").eq("user_id", userId).is("revoked_at", null);
  if (appsError) throw appsError;
  const musicApps = (activeApps ?? []).filter(app => /music/i.test(app.app_slug));
  const otherApps = (activeApps ?? []).filter(app => !/music/i.test(app.app_slug));

  const { data: authSessions, error: sessionsError } = await admin.rpc(
    "pocu_id_security_list_auth_sessions", { p_user_id: userId },
  );
  if (sessionsError) throw sessionsError;
  let revokedAuthSessions = 0;
  for (const session of authSessions ?? []) {
    const { data: revoked, error } = await admin.rpc("pocu_id_security_revoke_auth_session", {
      p_user_id: userId, p_session_id: session.id,
    });
    if (error) throw error;
    if (revoked) revokedAuthSessions += 1;
  }

  const { data: pocuSessions, error: pocuSessionsError } = await admin.from("pocu_id_sessions")
    .update({ revoked_at: now }).eq("user_id", userId).is("revoked_at", null).select("id");
  if (pocuSessionsError) throw pocuSessionsError;

  let revokedConnectedApps = 0;
  for (const app of otherApps) {
    const { data, error } = await admin.from("pocu_id_connected_apps")
      .update({ revoked_at: now }).eq("id", app.id).eq("user_id", userId)
      .is("revoked_at", null).select("id");
    if (error) throw error;
    revokedConnectedApps += data?.length ?? 0;
  }

  const { data: invalidatedCodes, error: codesError } = await admin.from("pocu_id_authorization_codes")
    .update({ used_at: now }).eq("user_id", userId).is("used_at", null)
    .gt("expires_at", now).select("code_hash");
  if (codesError) throw codesError;

  const [avatarFolderPaths, ownedStorageObjects] = await Promise.all([
    listAvatarObjectPaths(userId),
    admin.rpc("pocu_id_owned_storage_objects", { p_user_id: userId }),
  ]);
  if (ownedStorageObjects.error) throw ownedStorageObjects.error;
  const avatarPaths = [...new Set([
    ...avatarFolderPaths,
    ...(ownedStorageObjects.data ?? [])
      .filter((item: { bucket_id: string }) => item.bucket_id === "pocu-id-avatars")
      .map((item: { object_name: string }) => item.object_name),
  ])];
  let removedAvatarObjects = 0;
  for (let offset = 0; offset < avatarPaths.length; offset += 100) {
    const batch = avatarPaths.slice(offset, offset + 100);
    const { data, error } = await admin.storage.from("pocu-id-avatars").remove(batch);
    if (error) throw error;
    removedAvatarObjects += data?.length ?? batch.length;
  }

  let musicDeletion: Record<string, unknown> | null = null;
  try {
    musicDeletion = await deletePocuMusicAccount(userId, requestId);
  } catch (error) {
    console.error("Pocu Music deletion handshake failed", { requestId, error });
    return { prepared: false, blockers: ["pocu_music_deletion_failed"], note: "Pocu Music не подтвердил удаление. Аккаунт Pocu ID пока не удаляется; повторите подготовку после восстановления связи." };
  }

  let marketDeletion: Record<string, unknown>;
  try {
    marketDeletion = await deletePocuMarketAccount(userId, requestId);
  } catch (error) {
    console.error("Pocu Market deletion handshake failed", { requestId, error });
    return { prepared: false, blockers: ["pocu_market_deletion_failed"], note: "Pocu Market не подтвердил анонимизацию. Удаление Pocu ID приостановлено; повторите подготовку после проверки ошибки." };
  }

  const cleanup = {
    revokedAuthSessions,
    revokedPocuIdSessions: pocuSessions?.length ?? 0,
    revokedConnectedApps: revokedConnectedApps + musicApps.length,
    invalidatedAuthorizationCodes: invalidatedCodes?.length ?? 0,
    removedAvatarObjects,
    preservedPocuMusicConnections: [],
    musicDeletion,
    marketDeletion,
  };
  const { error: musicAuditError } = await admin.from("pocu_id_admin_audit_log").insert({
    actor_user_id: actorUserId,
    target_user_id: userId,
    action: musicDeletion?.linked === true ? "pocu_music_account_deleted" : "pocu_music_deletion_checked",
    metadata: { request_id: requestId, ...(musicDeletion ?? {}) },
  });
  if (musicAuditError) throw musicAuditError;
  const { error: marketAuditError } = await admin.from("pocu_id_admin_audit_log").insert({
    actor_user_id: actorUserId,
    target_user_id: userId,
    action: "pocu_market_account_anonymized",
    metadata: { request_id: requestId, ...marketDeletion },
  });
  if (marketAuditError) throw marketAuditError;
  const { error: auditError } = await admin.from("pocu_id_admin_audit_log").insert({
    actor_user_id: actorUserId,
    target_user_id: userId,
    action: "deletion_cleanup_prepared",
    metadata: { request_id: requestId, ...cleanup },
    created_at: now,
  });
  if (auditError) throw auditError;

  return {
    prepared: true,
    cleanup,
    blockers: [],
    preflight: await deletionPreflight(requestId),
    note: "Pocu ID cleanup, Pocu Music deletion, and Pocu Market anonymization are complete. The Pocu ID account itself has not yet been deleted.",
  };
}
async function deletionPreflight(requestId: string) {
  const { data: request, error: requestError } = await admin.from("pocu_id_deletion_requests")
    .select("id,user_id,status,requested_at").eq("id", requestId).maybeSingle();
  if (requestError) throw requestError;
  if (!request) return {
    request: { id: requestId, status: "not_found" },
    checks: { accountExists: false, requestReadyForDeletion: false, authSessionsToRevoke: 0, pocuIdSessionsToRevoke: 0, activeConnectedApps: 0, activePocuMusicConnections: [], pendingAuthorizationCodes: 0, avatarObjects: 0, otherStorageObjects: 0 },
    canProceed: false,
    blockers: ["request_not_found"],
    note: "Запрос не найден. Проверка не изменила данные.",
  };
  if (!request.user_id) return {
    request: { id: request.id, status: request.status },
    checks: { accountExists: false, requestReadyForDeletion: request.status === "reviewing" || request.status === "processing", authSessionsToRevoke: 0, pocuIdSessionsToRevoke: 0, activeConnectedApps: 0, activePocuMusicConnections: [], pendingAuthorizationCodes: 0, avatarObjects: 0, otherStorageObjects: 0 },
    canProceed: false,
    blockers: ["account_reference_missing"],
    note: "У запроса больше нет связи с аккаунтом. Проверка не изменила данные.",
  };
  const userId = request.user_id;

  const [userResult, sessionsResult, pocuIdSessionsResult, appsResult, codesResult, avatarObjects, ownedObjectsResult] = await Promise.all([
    admin.auth.admin.getUserById(userId),
    admin.rpc("pocu_id_security_list_auth_sessions", { p_user_id: userId }),
    admin.from("pocu_id_sessions").select("id", { count: "exact", head: true })
      .eq("user_id", userId).is("revoked_at", null),
    admin.from("pocu_id_connected_apps").select("app_slug,scopes,connected_at,revoked_at")
      .eq("user_id", userId).is("revoked_at", null),
    admin.from("pocu_id_authorization_codes").select("code_hash", { count: "exact", head: true })
      .eq("user_id", userId).is("used_at", null).gt("expires_at", new Date().toISOString()),
    countAvatarObjects(userId),
    admin.rpc("pocu_id_owned_storage_objects", { p_user_id: userId }),
  ]);
  if (userResult.error && userResult.error.status !== 404) throw userResult.error;
  if (sessionsResult.error) throw sessionsResult.error;
  if (pocuIdSessionsResult.error) throw pocuIdSessionsResult.error;
  if (appsResult.error) throw appsResult.error;
  if (codesResult.error) throw codesResult.error;
  if (ownedObjectsResult.error) throw ownedObjectsResult.error;

  const activeApps = appsResult.data ?? [];
  const musicApps = activeApps.filter(app => /music/i.test(app.app_slug));
  const ownedAvatarObjects = (ownedObjectsResult.data ?? []).filter((item: { bucket_id: string }) => item.bucket_id === "pocu-id-avatars");
  const avatarObjectCount = Math.max(avatarObjects, ownedAvatarObjects.length);
  const nonAvatarObjects = (ownedObjectsResult.data ?? []).filter((item: { bucket_id: string }) => item.bucket_id !== "pocu-id-avatars");
  const userExists = !userResult.error && !!userResult.data.user;
  const statusReady = request.status === "reviewing" || request.status === "processing";
  const checks = {
    accountExists: userExists,
    requestReadyForDeletion: statusReady,
    authSessionsToRevoke: sessionsResult.data?.length ?? 0,
    pocuIdSessionsToRevoke: pocuIdSessionsResult.count ?? 0,
    activeConnectedApps: activeApps.length,
    activePocuMusicConnections: musicApps.map(app => app.app_slug),
    pendingAuthorizationCodes: codesResult.count ?? 0,
    avatarObjects: avatarObjectCount,
    otherStorageObjects: nonAvatarObjects.length,
  };
  return {
    request: { id: request.id, status: request.status },
    checks,
    canProceed: userExists && statusReady &&
      (sessionsResult.data?.length ?? 0) === 0 &&
      (pocuIdSessionsResult.count ?? 0) === 0 &&
      activeApps.length === 0 &&
      (codesResult.count ?? 0) === 0 &&
      avatarObjectCount === 0 &&
      nonAvatarObjects.length === 0,
    blockers: [
      ...(!userExists ? ["account_not_found"] : []),
      ...(!statusReady ? ["request_must_be_in_review"] : []),
      ...((sessionsResult.data?.length ?? 0) > 0 ? ["auth_sessions_must_be_revoked"] : []),
      ...((pocuIdSessionsResult.count ?? 0) > 0 ? ["pocu_id_sessions_must_be_revoked"] : []),
      ...(activeApps.length > 0 ? ["connected_apps_must_be_revoked"] : []),
      ...(musicApps.length > 0 ? ["pocu_music_handshake_required"] : []),
      ...((codesResult.count ?? 0) > 0 ? ["pending_authorization_codes_must_expire_or_be_revoked"] : []),
      ...(avatarObjectCount > 0 ? ["avatar_objects_must_be_removed"] : []),
      ...(nonAvatarObjects.length > 0 ? ["other_storage_objects_require_review"] : []),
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

async function assertDeletionClear(userId: string) {
  const [sessions, pocuSessions, apps, codes, avatars, ownedObjects] = await Promise.all([
    admin.rpc("pocu_id_security_list_auth_sessions", { p_user_id: userId }),
    admin.from("pocu_id_sessions").select("id", { count: "exact", head: true })
      .eq("user_id", userId).is("revoked_at", null),
    admin.from("pocu_id_connected_apps").select("app_slug")
      .eq("user_id", userId).is("revoked_at", null),
    admin.from("pocu_id_authorization_codes").select("code_hash", { count: "exact", head: true })
      .eq("user_id", userId).is("used_at", null).gt("expires_at", new Date().toISOString()),
    countAvatarObjects(userId),
    admin.rpc("pocu_id_owned_storage_objects", { p_user_id: userId }),
  ]);
  if (sessions.error) throw sessions.error;
  if (pocuSessions.error) throw pocuSessions.error;
  if (apps.error) throw apps.error;
  if (codes.error) throw codes.error;
  if (ownedObjects.error) throw ownedObjects.error;
  const activeApps = apps.data ?? [];
  const ownedAvatarObjects = (ownedObjects.data ?? []).filter((item: { bucket_id: string }) => item.bucket_id === "pocu-id-avatars");
  const avatarObjectCount = Math.max(avatars, ownedAvatarObjects.length);
  const nonAvatarObjects = (ownedObjects.data ?? []).filter((item: { bucket_id: string }) => item.bucket_id !== "pocu-id-avatars");
  const blockers = [
    ...((sessions.data?.length ?? 0) ? ["auth_sessions_must_be_revoked"] : []),
    ...((pocuSessions.count ?? 0) ? ["pocu_id_sessions_must_be_revoked"] : []),
    ...(activeApps.length ? ["connected_apps_must_be_revoked"] : []),
    ...(activeApps.some(app => /music/i.test(app.app_slug)) ? ["pocu_music_handshake_required"] : []),
    ...((codes.count ?? 0) ? ["pending_authorization_codes_must_expire_or_be_revoked"] : []),
    ...(avatarObjectCount ? ["avatar_objects_must_be_removed"] : []),
    ...(nonAvatarObjects.length ? ["other_storage_objects_require_review"] : []),
  ];
  return { blockers, checks: {
    authSessions: sessions.data?.length ?? 0,
    pocuIdSessions: pocuSessions.count ?? 0,
    activeConnectedApps: activeApps.length,
    pendingAuthorizationCodes: codes.count ?? 0,
    avatarObjects: avatarObjectCount,
    otherStorageObjects: nonAvatarObjects.length,
  } };
}

async function executeDeletion(requestId: string, actorUserId: string) {
  const { data: request, error: requestError } = await admin.from("pocu_id_deletion_requests")
    .select("id,user_id,status,execution_target_user_id").eq("id", requestId).maybeSingle();
  if (requestError) throw requestError;
  if (!request) return { deleted: false, error: "request_not_found" };
  if (request.status !== "processing") return { deleted: false, error: "request_must_be_processing" };
  if (!request.user_id) {
    const targetId = request.execution_target_user_id;
    if (!targetId) return { deleted: false, error: "deletion_target_missing" };
    if (targetId === actorUserId) return { deleted: false, error: "cannot_delete_own_account" };
    const { error } = await admin.auth.admin.getUserById(targetId);
    if (error && error.status === 404) {
      const { data: completed, error: completeError } = await admin.rpc("pocu_id_complete_deletion_request", {
        p_request_id: requestId, p_actor_user_id: actorUserId,
      });
      if (completeError) throw completeError;
      return { deleted: completed === true, finalized: true, recovered: true };
    }
    if (error) throw error;
    return { deleted: false, error: "account_still_exists" };
  }
  if (request.user_id === actorUserId) return { deleted: false, error: "cannot_delete_own_account" };

  const before = await assertDeletionClear(request.user_id);
  if (before.blockers.length) return { deleted: false, error: before.blockers[0], blockers: before.blockers, checks: before.checks };

  const { data: claimRows, error: claimError } = await admin.rpc("pocu_id_claim_deletion_execution", {
    p_request_id: requestId, p_actor_user_id: actorUserId,
  });
  if (claimError) throw claimError;
  const claim = claimRows?.[0];
  if (!claim?.claimed) {
    // Recovery path: the Auth deletion may have succeeded before a network interruption.
    const targetId = claim?.target_user_id as string | undefined;
    if (targetId) {
      const { error } = await admin.auth.admin.getUserById(targetId);
      if (error && error.status === 404) {
        const { data: completed, error: completeError } = await admin.rpc("pocu_id_complete_deletion_request", {
          p_request_id: requestId, p_actor_user_id: actorUserId,
        });
        if (completeError) throw completeError;
        return { deleted: completed === true, recovered: true };
      }
      if (error) throw error;
    }
    return { deleted: false, error: "deletion_already_running" };
  }

  const targetId = claim.target_user_id as string;
  try {
    const finalChecks = await assertDeletionClear(targetId);
    if (finalChecks.blockers.length) {
      await admin.rpc("pocu_id_release_deletion_execution", { p_request_id: requestId, p_actor_user_id: actorUserId });
      return { deleted: false, error: finalChecks.blockers[0], blockers: finalChecks.blockers, checks: finalChecks.checks };
    }

    const { error: deleteError } = await admin.auth.admin.deleteUser(targetId, false);
    if (deleteError) {
      await admin.rpc("pocu_id_release_deletion_execution", { p_request_id: requestId, p_actor_user_id: actorUserId });
      throw deleteError;
    }
    const { data: completed, error: completeError } = await admin.rpc("pocu_id_complete_deletion_request", {
      p_request_id: requestId, p_actor_user_id: actorUserId,
    });
    if (completeError) {
      console.error("Auth user deleted but request finalization needs retry", { requestId, targetId, completeError });
      return { deleted: true, finalized: false, recoverable: true };
    }
    return { deleted: completed === true, finalized: true };
  } catch (error) {
    await admin.rpc("pocu_id_release_deletion_execution", { p_request_id: requestId, p_actor_user_id: actorUserId });
    throw error;
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (origin && !allowedOrigins.has(origin)) return json({ error: "origin_not_allowed" }, 403, origin);
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405, origin);
  try {
    const body = await req.json().catch(() => ({}));
    const action = body?.action;
    if (action === "request_deletion" || action === "cancel_deletion") {
      const auth = await verifiedUser(req, origin);
      if ("response" in auth) return auth.response!;
      const reauth = await requireRecentDeletionAuth(auth.user.id, auth.claims, origin);
      if (reauth) return reauth;
      if (action === "request_deletion") {
        const request = await requestDeletion(auth.user.id);
        return json({ request }, 200, origin);
      }
      return json(await cancelDeletion(auth.user.id), 200, origin);
    }
    const auth = await authenticateAdmin(req, origin);
    if ("response" in auth) return auth.response!;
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
      case "prepare_deletion": {
        const totp = auth.claims.amr?.find(item => item.method === "totp");
        if (!isRecent(totp?.timestamp, 5 * 60)) {
          return json({ error: "reauthentication_required" }, 403, origin);
        }
        const requestId = typeof body.request_id === "string" ? body.request_id : "";
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
          return json({ error: "invalid_request_id" }, 400, origin);
        }
        const result = await prepareDeletion(requestId, auth.user.id);
        if (!result.prepared) {
          return json({ error: result.blockers[0] ?? "preparation_blocked", result }, 409, origin);
        }
        return json({ result }, 200, origin);
      }
      case "execute_deletion": {
        const totp = auth.claims.amr?.find(item => item.method === "totp");
        if (!isRecent(totp?.timestamp, 5 * 60)) {
          return json({ error: "reauthentication_required" }, 403, origin);
        }
        const requestId = typeof body.request_id === "string" ? body.request_id : "";
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
          return json({ error: "invalid_request_id" }, 400, origin);
        }
        const result = await executeDeletion(requestId, auth.user.id);
        if (!result.deleted) return json({ error: result.error ?? "deletion_blocked", result }, 409, origin);
        return json({ result }, 200, origin);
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
