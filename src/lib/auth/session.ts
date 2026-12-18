import 'server-only';

// src/lib/auth/session.ts
import { cache } from 'react';
import { cookies } from 'next/headers';
import { db } from '@/lib/db';

export const SESSION_COOKIE = 'pocu_session';
const SESSION_TTL_DAYS = 30;

export async function createSession(
  userId: string,
  meta: { userAgent?: string; ipAddress?: string }
): Promise<string> {
  const expiresAt = new Date(
    Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000
  );

  const session = await db.orm.public.Session.create({
    id: crypto.randomUUID(),
    userId,
    userAgent: meta.userAgent ?? null,
    ipAddress: meta.ipAddress ?? null,
    expiresAt,
  });

  return session.id;
}

export async function setSessionCookie(sessionId: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, sessionId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_DAYS * 24 * 60 * 60,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
}

export const getSessionUser = cache(async () => {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get(SESSION_COOKIE)?.value;
  if (!sessionId) return null;

  const session = await db.orm.public.Session
    .where((s) => s.id.eq(sessionId))
    .first();
  if (!session || session.revokedAt) return null;
  if (new Date(session.expiresAt) < new Date()) return null;

  const user = await db.orm.public.User
    .where((u) => u.id.eq(session.userId))
    .first();
  return user ? { user, session } : null;
});
