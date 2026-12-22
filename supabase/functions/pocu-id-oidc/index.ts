import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ISSUER = "https://pocubrand.github.io/pocu-id/";
const SITE = "https://pocubrand.github.io/pocu-id";
const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const ALLOWED_ORIGINS = new Set([
  "https://pocubrand.github.io",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);
function corsHeaders(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.has(origin) ? origin : "https://pocubrand.github.io",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Vary": "Origin",
  };
}
const json = (body: unknown, status = 200, req?: Request) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(req?.headers.get("origin") ?? null), "Content-Type": "application/json", "Cache-Control": "no-store" } });
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0));
const utf8 = new TextEncoder();
async function sha256(value: string) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", utf8.encode(value)));
}
async function hashHex(value: string) {
  return [...await sha256(value)].map(x => x.toString(16).padStart(2, "0")).join("");
}
function randomToken(bytes = 32) {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return b64url(b);
}
function decodeJwtPart(value: string) {
  return JSON.parse(new TextDecoder().decode(fromB64url(value)));
}
async function signJwt(claims: Record<string, unknown>, key: CryptoKey, kid: string) {
  const head = b64url(utf8.encode(JSON.stringify({ alg: "RS256", typ: "JWT", kid })));
  const body = b64url(utf8.encode(JSON.stringify(claims)));
  const input = head + "." + body;
  const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, utf8.encode(input)));
  return input + "." + b64url(signature);
}
async function getSigningKey() {
  const kid = "pocu-id-rs256-1";
  const { data: existing, error } = await admin.from("pocu_id_oidc_signing_keys").select("private_key_pem,public_jwk").eq("key_id", kid).maybeSingle();
  if (error) throw error;
  if (existing) {
    const pem = existing.private_key_pem.replace(/-----[^-]+-----/g, "").replace(/\s/g, "");
    const pkcs8 = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
    const key = await crypto.subtle.importKey("pkcs8", pkcs8, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
    return { key, jwk: existing.public_jwk, kid };
  }
  const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1,0,1]), hash: "SHA-256" }, true, ["sign","verify"]);
  const privateBytes = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const privatePem = "-----BEGIN PRIVATE KEY-----\n" + btoa(String.fromCharCode(...privateBytes)).match(/.{1,64}/g)!.join("\n") + "\n-----END PRIVATE KEY-----";
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const publicJwk = { kty: jwk.kty, use: "sig", alg: "RS256", kid, n: jwk.n, e: jwk.e };
  const { error: insertError } = await admin.from("pocu_id_oidc_signing_keys").insert({ key_id: kid, private_key_pem: privatePem, public_jwk: publicJwk });
  if (insertError) {
    const { data: raced } = await admin.from("pocu_id_oidc_signing_keys").select("private_key_pem,public_jwk").eq("key_id", kid).maybeSingle();
    if (!raced) throw insertError;
    const pem = raced.private_key_pem.replace(/-----[^-]+-----/g, "").replace(/\s/g, "");
    const pkcs8 = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
    const key = await crypto.subtle.importKey("pkcs8", pkcs8, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
    return { key, jwk: raced.public_jwk, kid };
  }
  return { key: pair.privateKey, jwk: publicJwk, kid };
}
async function getUserFromBearer(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return null;
  const token = auth.slice(7);
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  try {
    const claims = decodeJwtPart(token.split(".")[1]);
    return { user: data.user, aal: claims.aal };
  } catch {
    return null;
  }
}
async function hasPendingDeletion(userId: string) {
  const { data, error } = await admin.from("pocu_id_user_settings")
    .select("delete_requested_at").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return !!data?.delete_requested_at;
}
async function verifyPkce(verifier: string, challenge: string) {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) return false;
  return b64url(await sha256(verifier)) === challenge;
}
async function verifyAccessToken(token: string) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const header = decodeJwtPart(parts[0]);
    const payload = decodeJwtPart(parts[1]);
    const now = Math.floor(Date.now() / 1000);
    if (header.alg !== "RS256" || payload.iss !== ISSUER || typeof payload.exp !== "number" || payload.exp <= now || typeof payload.iat !== "number" || payload.iat > now + 60 || typeof payload.sub !== "string" || typeof payload.aud !== "string" || payload.token_use !== "access" || typeof header.kid !== "string") return null;
    const { data } = await admin.from("pocu_id_oidc_signing_keys").select("public_jwk").eq("key_id", header.kid).maybeSingle();
    if (!data) return null;
    const key = await crypto.subtle.importKey("jwk", data.public_jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, fromB64url(parts[2]), utf8.encode(parts[0] + "." + parts[1]));
    return valid ? payload : null;
  } catch { return null; }
}
async function readBody(req: Request): Promise<Record<string, unknown>> {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(await req.text()));
  if (type.includes("application/json")) {
    const value: unknown = await req.json();
    if (typeof value === "object" && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
  }
  return {};
}
async function authenticateClient(req: Request, body: Record<string, unknown>) {
  let clientId = String(body.client_id ?? "");
  let secret = String(body.client_secret ?? "");
  const auth = req.headers.get("authorization") ?? "";
  if (auth.startsWith("Basic ")) {
    const [id, ...rest] = atob(auth.slice(6)).split(":");
    clientId = id;
    secret = rest.join(":");
  }
  if (!clientId) return null;
  const { data: client } = await admin.from("pocu_id_oauth_clients").select("*").eq("client_id", clientId).maybeSingle();
  if (!client) return null;
  if (!client.is_public) {
    if (!secret || !client.client_secret_hash || await hashHex(secret) !== client.client_secret_hash) return null;
  }
  return client;
}
async function authorizeGet(req: Request) {
  const url = new URL(req.url);
  const clientId = url.searchParams.get("client_id") ?? "";
  const redirectUri = url.searchParams.get("redirect_uri") ?? "";
  const { data: client } = await admin.from("pocu_id_oauth_clients").select("client_id,redirect_uris").eq("client_id", clientId).maybeSingle();
  if (!client || !(client.redirect_uris ?? []).includes(redirectUri)) return json({ error: "invalid_client" }, 400, req);
  try { const target = new URL(redirectUri); if (target.protocol !== "https:" && target.hostname !== "localhost") return json({ error: "invalid_redirect_uri" }, 400, req); } catch { return json({ error: "invalid_redirect_uri" }, 400, req); }
  const params = new URLSearchParams(url.searchParams);
  return Response.redirect(SITE + "/oauth/consent/?" + params.toString(), 302);
}
async function authorizePost(req: Request) {
  const auth = await getUserFromBearer(req);
  if (!auth) return json({ error: "unauthorized" }, 401, req);
  const user = auth.user;
  const { data: mfaEnabled, error: mfaError } = await admin.rpc(
    "pocu_id_has_verified_mfa",
    { p_user_id: user.id },
  );
  if (mfaError) throw mfaError;
  if (mfaEnabled && auth.aal !== "aal2") return json({ error: "mfa_required" }, 403, req);
  if (await hasPendingDeletion(user.id)) return json({ error: "account_deletion_pending" }, 403, req);
  const body = await readBody(req);
  const clientId = String(body.client_id ?? "");
  const redirectUri = String(body.redirect_uri ?? "");
  const { data: client } = await admin.from("pocu_id_oauth_clients").select("*").eq("client_id", clientId).maybeSingle();
  if (!client || !(client.redirect_uris ?? []).includes(redirectUri)) return json({ error: "invalid_client" }, 400, req);
  let redirectTarget: URL;
  try { redirectTarget = new URL(redirectUri); if (redirectTarget.protocol !== "https:" && redirectTarget.hostname !== "localhost") return json({ error: "invalid_redirect_uri" }, 400, req); } catch { return json({ error: "invalid_redirect_uri" }, 400, req); }
  if (body.action === "deny") {
    redirectTarget.searchParams.set("error", "access_denied");
    if (body.state) redirectTarget.searchParams.set("state", String(body.state));
    return json({ redirect_to: redirectTarget.toString() }, 200, req);
  }
  // Supabase Auth adds "openid" automatically; normalize duplicate scopes defensively.
  const scopes = [...new Set(String(body.scope ?? "openid").split(/\s+/).filter(Boolean))];
  if (!scopes.includes("openid") || scopes.some(s => !["openid","profile","email"].includes(s))) return json({ error: "invalid_scope" }, 400, req);
  const registeredScopes = Array.isArray(client.scopes) ? client.scopes : ["openid"];
  if (scopes.some(scope => !registeredScopes.includes(scope))) return json({ error: "invalid_scope" }, 400, req);
  const challenge = String(body.code_challenge ?? "");
  const method = String(body.code_challenge_method ?? "");
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge) || method !== "S256") return json({ error: "invalid_request", error_description: "PKCE S256 required" }, 400, req);

  // Silent re-authorization is allowed only when this user has an active
  // connection for this exact client and previously granted every requested scope.
  if (body.action === "check") {
    const { data: connection, error: connectionError } = await admin
      .from("pocu_id_connected_apps")
      .select("scopes")
      .eq("user_id", user.id)
      .eq("app_slug", clientId)
      .is("revoked_at", null)
      .maybeSingle();
    if (connectionError) throw connectionError;
    const grantedScopes = Array.isArray(connection?.scopes) ? connection.scopes : [];
    if (!connection || scopes.some(scope => !grantedScopes.includes(scope))) {
      return json({ consent_required: true }, 200, req);
    }
  } else if (body.action !== "allow") {
    return json({ error: "invalid_request" }, 400, req);
  }

  const code = randomToken(32);
  const { error } = await admin.from("pocu_id_authorization_codes").insert({
    code_hash: await hashHex(code), client_id: clientId, user_id: user.id, redirect_uri: redirectUri,
    scopes, code_challenge: challenge || null, nonce: String(body.nonce ?? "") || null, auth_aal: auth.aal === "aal2" ? "aal2" : "aal1",
    expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
  });
  if (error) return json({ error: "server_error" }, 500, req);
  const target = new URL(redirectUri);
  target.searchParams.set("code", code);
  if (body.state) target.searchParams.set("state", String(body.state));
  return json({ redirect_to: target.toString() }, 200, req);
}
async function tokenPost(req: Request) {
  const body = await readBody(req);
  const client = await authenticateClient(req, body);
  if (!client) return json({ error: "invalid_client" }, 401, req);
  if (body.grant_type !== "authorization_code") return json({ error: "unsupported_grant_type" }, 400, req);
  const code = String(body.code ?? "");
  const redirectUri = String(body.redirect_uri ?? "");
  const verifier = String(body.code_verifier ?? "");
  if (!code || !redirectUri) return json({ error: "invalid_request" }, 400, req);
  const codeHash = await hashHex(code);
  const { data: record } = await admin.from("pocu_id_authorization_codes").select("*").eq("code_hash", codeHash).eq("client_id", client.client_id).maybeSingle();
  if (!record || record.used_at || new Date(record.expires_at).getTime() < Date.now() || record.redirect_uri !== redirectUri) return json({ error: "invalid_grant" }, 400, req);
  if (await hasPendingDeletion(record.user_id)) return json({ error: "account_deletion_pending" }, 400, req);
  const { data: mfaEnabled, error: mfaError } = await admin.rpc(
    "pocu_id_has_verified_mfa",
    { p_user_id: record.user_id },
  );
  if (mfaError) throw mfaError;
  if (mfaEnabled && record.auth_aal !== "aal2") {
    const { error: invalidateError } = await admin.from("pocu_id_authorization_codes")
      .update({ used_at: new Date().toISOString() })
      .eq("code_hash", codeHash)
      .is("used_at", null);
    if (invalidateError) throw invalidateError;
    return json({ error: "invalid_grant", error_description: "MFA reauthentication required" }, 400, req);
  }
  if (record.code_challenge && (!verifier || !await verifyPkce(verifier, record.code_challenge))) return json({ error: "invalid_grant", error_description: "PKCE verification failed" }, 400, req);
  if (client.is_public && !record.code_challenge) return json({ error: "invalid_grant", error_description: "PKCE required" }, 400, req);
  const { data: consumed, error: consumeError } = await admin.from("pocu_id_authorization_codes").update({ used_at: new Date().toISOString() }).eq("code_hash", codeHash).is("used_at", null).gt("expires_at", new Date().toISOString()).select("user_id,scopes,nonce").maybeSingle();
  if (consumeError || !consumed) return json({ error: "invalid_grant" }, 400, req);
  const { data: user } = await admin.auth.admin.getUserById(consumed.user_id);
  if (!user.user) return json({ error: "invalid_grant" }, 400, req);
  if (await hasPendingDeletion(consumed.user_id)) return json({ error: "account_deletion_pending" }, 400, req);
  const { data: profile } = await admin.from("pocu_id_profiles").select("username,display_name,avatar_url,email_verified").eq("id", user.user.id).maybeSingle();
  const now = Math.floor(Date.now()/1000);
  const { key, kid } = await getSigningKey();
  const scope = (consumed.scopes ?? []).join(" ");
  const baseClaims = { iss: ISSUER, sub: user.user.id, aud: client.client_id, iat: now, exp: now + 3600 };
  const accessToken = await signJwt({ ...baseClaims, scope, token_use: "access" }, key, kid);
  const idClaims: Record<string, unknown> = { ...baseClaims, auth_time: now };
  if (consumed.nonce) idClaims.nonce = consumed.nonce;
  if ((consumed.scopes ?? []).includes("email")) {
    idClaims.email = user.user.email;
    idClaims.email_verified = !!profile?.email_verified;
  }
  if ((consumed.scopes ?? []).includes("profile")) {
    idClaims.preferred_username = profile?.username;
    idClaims.name = profile?.display_name ?? profile?.username;
    idClaims.picture = profile?.avatar_url;
  }
  const idToken = await signJwt(idClaims, key, kid);
  const { error: connectedError } = await admin.from("pocu_id_connected_apps").upsert({
    user_id: user.user.id,
    app_slug: String(client.client_id),
    scopes: consumed.scopes ?? [],
    connected_at: new Date().toISOString(),
    revoked_at: null,
  }, { onConflict: "user_id,app_slug" });
  if (connectedError) throw connectedError;
  return json({ access_token: accessToken, token_type: "Bearer", expires_in: 3600, id_token: idToken, scope }, 200, req);
}
async function userinfo(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json({ error: "invalid_token" }, 401, req);
  const claims = await verifyAccessToken(auth.slice(7));
  if (!claims || claims.token_use !== "access") return json({ error: "invalid_token" }, 401, req);
  const { data: connection, error: connectionError } = await admin
    .from("pocu_id_connected_apps")
    .select("id")
    .eq("user_id", String(claims.sub))
    .eq("app_slug", String(claims.aud))
    .is("revoked_at", null)
    .maybeSingle();
  if (connectionError) throw connectionError;
  if (!connection) return json({ error: "invalid_token" }, 401, req);
  const { data: user } = await admin.auth.admin.getUserById(String(claims.sub));
  if (!user.user) return json({ error: "invalid_token" }, 401, req);
  const { data: profile } = await admin.from("pocu_id_profiles").select("username,display_name,avatar_url,email_verified").eq("id", user.user.id).maybeSingle();
  const scopes = String(claims.scope ?? "").split(/\s+/);
  const result: Record<string, unknown> = { sub: user.user.id };
  if (scopes.includes("email")) { result.email = user.user.email; result.email_verified = !!profile?.email_verified; }
  if (scopes.includes("profile")) {
    result.preferred_username = profile?.username;
    result.name = profile?.display_name ?? profile?.username;
    result.picture = profile?.avatar_url;
  }
  return json(result, 200, req);
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req.headers.get("origin")) });
  const path = new URL(req.url).pathname.split("/").filter(Boolean).pop() ?? "";
  try {
    if (path === "authorize" && req.method === "GET") return await authorizeGet(req);
    if (path === "authorize" && req.method === "POST") return await authorizePost(req);
    if (path === "token" && req.method === "POST") return await tokenPost(req);
    if (path === "userinfo" && (req.method === "GET" || req.method === "POST")) return await userinfo(req);
    if (path === "jwks" && req.method === "GET") {
      const { jwk } = await getSigningKey();
      return json({ keys: [jwk] }, 200, req);
    }
    return json({ error: "not_found" }, 404, req);
  } catch (error) {
    console.error("pocu-id-oidc error", error);
    return json({ error: "server_error" }, 500, req);
  }
});
