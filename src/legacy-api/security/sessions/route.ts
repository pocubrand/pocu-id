// src/app/api/security/sessions/route.ts
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth/session';

export async function GET() {
  const result = await getSessionUser();
  if (!result) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 });
  }
  const { user, session: currentSession } = result;

  const all = await db.orm.public.Session
    .where((s) => s.userId.eq(user.id))
    .all();

  const now = new Date();
  const sessions = all
    .filter((s) => !s.revokedAt && new Date(s.expiresAt) > now)
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
    .map((s) => ({
      id: s.id,
      userAgent: s.userAgent,
      ipAddress: s.ipAddress,
      createdAt: s.createdAt,
      expiresAt: s.expiresAt,
      isCurrent: s.id === currentSession.id,
    }));

  return NextResponse.json({ sessions });
}