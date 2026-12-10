// src/app/api/auth/logout/route.ts
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import {
  SESSION_COOKIE,
  clearSessionCookie,
  getSessionUser,
} from '@/lib/auth/session';
import { cookies } from 'next/headers';

export async function POST() {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get(SESSION_COOKIE)?.value;

  if (sessionId) {
    try {
      await db.orm.public.Session
        .where((s) => s.id.eq(sessionId))
        .update({ revokedAt: new Date() });
    } catch (e) {
      console.warn('[logout] не удалось отозвать сессию', e);
    }
  }

  await clearSessionCookie();
  return NextResponse.json({ message: 'Выход выполнен' });
}