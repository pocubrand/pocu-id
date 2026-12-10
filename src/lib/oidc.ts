// src/lib/oidc.ts
import { SignJWT, jwtVerify, importPKCS8, importSPKI, calculateJwkThumbprint, exportJWK } from 'jose';
import { createHash, randomBytes } from 'crypto';

export function getIssuer(): string {
  return process.env.OIDC_ISSUER ?? 'https://layero.app';
}

// Оставляем константу для обратной совместимости, если она где-то импортируется
export const ISSUER = process.env.OIDC_ISSUER ?? 'https://layero.app';

let privateKeyPromise: Promise<CryptoKey> | null = null;
let publicKeyPromise: Promise<CryptoKey> | null = null;
let jwkPromise: Promise<Record<string, unknown>> | null = null;
let kidPromise: Promise<string> | null = null;

function decodePemFromB64(envValue: string | undefined, name: string): string {
  if (!envValue) {
    throw new Error(`Отсутствует переменная окружения ${name}`);
  }
  const cleanB64 = envValue.replace(/\s+/g, '');
  return Buffer.from(cleanB64, 'base64').toString('utf8').trim();
}

function privateKey() {
  if (!privateKeyPromise) {
    const pem = decodePemFromB64(process.env.OIDC_PRIVATE_KEY_B64, 'OIDC_PRIVATE_KEY_B64');
    privateKeyPromise = importPKCS8(pem, 'RS256').catch((err) => {
      privateKeyPromise = null;
      throw err;
    });
  }
  return privateKeyPromise;
}

function publicKey() {
  if (!publicKeyPromise) {
    const pem = decodePemFromB64(process.env.OIDC_PUBLIC_KEY_B64, 'OIDC_PUBLIC_KEY_B64');
    publicKeyPromise = importSPKI(pem, 'RS256').catch((err) => {
      publicKeyPromise = null;
      throw err;
    });
  }
  return publicKeyPromise;
}


export async function getKid(): Promise<string> {
  if (!kidPromise) {
    kidPromise = (async () => {
      const key = await publicKey();
      const jwk = await exportJWK(key);
      return await calculateJwkThumbprint(jwk, 'sha256');
    })();
  }
  return kidPromise;
}

export async function getJwks() {
  if (!jwkPromise) {
    jwkPromise = (async () => {
      const key = await publicKey();
      const jwk = await exportJWK(key);
      return { ...jwk, kid: await getKid(), alg: 'RS256', use: 'sig' };
    })();
  }
  return { keys: [await jwkPromise] };
}

export async function signIdToken(payload: {
  sub: string;
  email: string;
  email_verified: boolean;
  username: string;
  display_name?: string | null;
  avatar_url?: string | null;
  aud: string;
}): Promise<string> {
  const kid = await getKid();
  const now = Math.floor(Date.now() / 1000);
  const builder = new SignJWT({
    email: payload.email,
    email_verified: payload.email_verified,
    preferred_username: payload.username,
    name: payload.display_name ?? undefined,
    picture: payload.avatar_url ?? undefined,
  })
    .setProtectedHeader({ alg: 'RS256', kid, typ: 'JWT' })
    .setIssuer(ISSUER)
    .setSubject(payload.sub)
    .setAudience(payload.aud)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600);
  return builder.sign(await privateKey());
}

export async function signAccessToken(payload: {
  sub: string;
  aud: string;
  scope: string;
}): Promise<string> {
  const kid = await getKid();
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ scope: payload.scope })
    .setProtectedHeader({ alg: 'RS256', kid, typ: 'JWT' })
    .setIssuer(ISSUER)
    .setSubject(payload.sub)
    .setAudience(payload.aud)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(await privateKey());
}

export async function signRefreshToken(payload: { sub: string; aud: string }): Promise<string> {
  const kid = await getKid();
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ token_use: 'refresh' })
    .setProtectedHeader({ alg: 'RS256', kid, typ: 'JWT' })
    .setIssuer(ISSUER)
    .setSubject(payload.sub)
    .setAudience(payload.aud)
    .setIssuedAt(now)
    .setExpirationTime(now + 30 * 24 * 3600)
    .sign(await privateKey());
}

export async function verifyAccessToken(token: string): Promise<{ sub: string; scope: string; aud: string }> {
  const { payload } = await jwtVerify(token, await publicKey(), {
    issuer: ISSUER,
  });
  return {
    sub: String(payload.sub),
    scope: String(payload.scope ?? ''),
    aud: String(payload.aud ?? ''),
  };
}

// PKCE
export function verifyPkceS256(verifier: string, challenge: string): boolean {
  const computed = createHash('sha256').update(verifier).digest('base64url');
  return computed === challenge;
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}