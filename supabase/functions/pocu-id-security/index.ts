import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const allowedOrigins = new Set([
  "https://pocubrand.github.io",
  "http://localhost:3000",
]);
const corsHeaders = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowedOrigins.has(origin)
    ? origin
    : "https://pocubrand.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});

function json(body: unknown, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(origin),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function decodePayload(token: string): Record<string, unknown> | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
    return JSON.parse(new TextDecoder().decode(
      Uint8Array.from(atob(padded), (char) => char.charCodeAt(0)),
    ));
  } catch {
    return null;
  }
}

function deviceLabel(userAgent: string | null) {
  if (!userAgent) return "Неизвестное устройство";
  const os = /Windows/i.test(userAgent) ? "Windows"
    : /Android/i.test(userAgent) ? "Android"
    : /iPhone|iPad|iPod|iOS/i.test(userAgent) ? "iOS"
    : /Mac OS|Macintosh/i.test(userAgent) ? "macOS"
    : /Linux/i.test(userAgent) ? "Linux"
    : "Устройство";
  const browser = /Edg\//i.test(userAgent) || /EdgiOS/i.test(userAgent) ? "Edge"
    : /FxiOS/i.test(userAgent) || /Firefox\//i.test(userAgent) ? "Firefox"
    : /OPR\//i.test(userAgent) || /OPiOS/i.test(userAgent) ? "Opera"
    : /CriOS/i.test(userAgent) || (/Chrome\//i.test(userAgent) && !/Edg/i.test(userAgent)) ? "Chrome"
    : /Safari\//i.test(userAgent) ? "Safari"
    : "Браузер";
  return os + " · " + browser;
}

async function authenticate(req: Request, origin: string | null) {
  const authorization = req.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) {
    return { response: json({ error: "unauthorized" }, 401, origin) };
  }

  const token = authorization.slice(7);
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) {
    return { response: json({ error: "unauthorized" }, 401, origin) };
  }

  // The token is first verified by Supabase Auth above. Only then do we use
  // its session_id claim to correlate with the authoritative auth.sessions row.
  const claims = decodePayload(token);
  const { data: mfaEnabled, error: mfaError } = await admin.rpc(
    "pocu_id_has_verified_mfa",
    { p_user_id: data.user.id },
  );
  if (mfaError) throw mfaError;
  if (mfaEnabled && claims?.aal !== "aal2") {
    return { response: json({ error: "mfa_required" }, 403, origin) };
  }
  const sessionId = typeof claims?.session_id === "string" ? claims.session_id : null;
  if (!sessionId || claims?.sub !== data.user.id) {
    return { response: json({ error: "session_not_found" }, 401, origin) };
  }

  return { user: data.user, sessionId };
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders(origin) });
  }
  if (origin && !allowedOrigins.has(origin)) {
    return json({ error: "origin_not_allowed" }, 403, origin);
  }
  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405, origin);
  }

  try {
    const auth = await authenticate(req, origin);
    if ("response" in auth) return auth.response;

    const body = await req.json().catch(() => ({}));
    const action = body?.action;
    const { user, sessionId } = auth;

    const { data: authSessions, error: sessionsError } = await admin.rpc(
      "pocu_id_security_list_auth_sessions",
      { p_user_id: user.id },
    );
    if (sessionsError) throw sessionsError;

    const currentAuthSession = (authSessions ?? []).find(
      (session: { id: string }) => session.id === sessionId,
    );
    if (!currentAuthSession) {
      return json({ error: "session_not_active" }, 401, origin);
    }

    const now = new Date().toISOString();
    if (action === "revoke") {
      const targetSessionId = typeof body?.session_id === "string" ? body.session_id : "";
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetSessionId)) {
        return json({ error: "invalid_session_id" }, 400, origin);
      }
      if (targetSessionId === sessionId) {
        return json({ error: "cannot_revoke_current_session" }, 400, origin);
      }
      const target = (authSessions ?? []).find(
        (session: { id: string }) => session.id === targetSessionId,
      );
      if (!target) return json({ error: "session_not_found" }, 404, origin);

      const { data: revoked, error: revokeError } = await admin.rpc(
        "pocu_id_security_revoke_auth_session",
        { p_user_id: user.id, p_session_id: targetSessionId },
      );
      if (revokeError) throw revokeError;
      if (!revoked) return json({ error: "session_not_found" }, 404, origin);

      const { error: markError } = await admin
        .from("pocu_id_sessions")
        .update({ revoked_at: now })
        .eq("user_id", user.id)
        .eq("id", targetSessionId);
      if (markError) throw markError;
    } else if (action !== "record" && action !== "list") {
      return json({ error: "invalid_action" }, 400, origin);
    }

    const { data: latestAuthSessions, error: latestError } = await admin.rpc(
      "pocu_id_security_list_auth_sessions",
      { p_user_id: user.id },
    );
    if (latestError) throw latestError;
    const activeIds = (latestAuthSessions ?? []).map((session: { id: string }) => session.id);

    // Keep the Pocu ID inventory synchronized with Supabase Auth's source of truth.
    if (activeIds.length) {
      const rows = (latestAuthSessions ?? []).map((session: {
        id: string;
        created_at: string;
        updated_at: string;
        refreshed_at: string | null;
        user_agent: string | null;
        ip_address: string | null;
      }) => ({
        id: session.id,
        user_id: user.id,
        session_label: deviceLabel(session.user_agent),
        user_agent: session.user_agent,
        ip_address: session.ip_address,
        created_at: session.created_at,
        last_seen_at: session.refreshed_at ?? session.updated_at ?? now,
        revoked_at: null,
      }));
      const { error: syncError } = await admin
        .from("pocu_id_sessions")
        .upsert(rows, { onConflict: "id" });
      if (syncError) throw syncError;
    }

    const { data: knownSessions, error: knownError } = await admin
      .from("pocu_id_sessions")
      .select("id")
      .eq("user_id", user.id);
    if (knownError) throw knownError;
    const staleIds = (knownSessions ?? [])
      .map((row: { id: string }) => row.id)
      .filter((id: string) => !activeIds.includes(id));
    if (staleIds.length) {
      const { error: markError } = await admin
        .from("pocu_id_sessions")
        .update({ revoked_at: now })
        .eq("user_id", user.id)
        .in("id", staleIds)
        .is("revoked_at", null);
      if (markError) throw markError;
    }

    // Only the explicit post-login record action may create a new-login notice.
    // The database unique key makes this safe across retries and concurrent calls.
    if (action === "record") {
      const { data: preferences, error: preferencesError } = await admin
        .from("pocu_id_user_settings")
        .select("security_notifications")
        .eq("user_id", user.id)
        .maybeSingle();
      if (preferencesError) throw preferencesError;

      if (preferences?.security_notifications !== false) {
        const { error: noticeError } = await admin
          .from("pocu_id_notifications")
          .upsert({
            user_id: user.id,
            type: "security",
            title: "Новый вход в Pocu ID",
            body: `В аккаунт выполнен вход с устройства ${deviceLabel(currentAuthSession.user_agent)}. Если это были не вы, проверьте активные сеансы и смените пароль.`,
            dedupe_key: `new-login:${sessionId}`,
          }, { onConflict: "user_id,dedupe_key", ignoreDuplicates: true });
        if (noticeError) throw noticeError;
      }
    }

    // Record the authenticated current session idempotently. Using Auth's
    // created_at also backfills sessions that predate this feature without
    // pretending that the user signed in at the time the history was viewed.
    const { error: historyError } = await admin
      .from("pocu_id_login_history")
      .upsert({
        user_id: user.id,
        auth_session_id: sessionId,
        ip_address: currentAuthSession.ip_address,
        user_agent: currentAuthSession.user_agent,
        success: true,
        created_at: currentAuthSession.created_at,
      }, { onConflict: "auth_session_id", ignoreDuplicates: true });
    if (historyError) throw historyError;

    const { data: sessions, error: listError } = await admin
      .from("pocu_id_sessions")
      .select("id,session_label,user_agent,ip_address,last_seen_at,created_at")
      .eq("user_id", user.id)
      .is("revoked_at", null)
      .order("last_seen_at", { ascending: false });
    if (listError) throw listError;

    const { data: history, error: historyListError } = await admin
      .from("pocu_id_login_history")
      .select("id,success,ip_address,user_agent,created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(15);
    if (historyListError) throw historyListError;

    return json({
      sessions: (sessions ?? []).map((session) => ({
        ...session,
        is_current: session.id === sessionId,
        location: null,
      })),
      history: history ?? [],
      current_session_id: sessionId,
    }, 200, origin);
  } catch (error) {
    console.error("Pocu ID security request failed:", error);
    return json({ error: "internal_error" }, 500, origin);
  }
});
