// src/app/api/security/sessions/revoke-all/route.ts
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth/session';

export async function POST() {
  const result = await getSessionUser();
  if (!result) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 });
  }
  const { user, session: currentSession } = result;

  await db.orm.public.Session
    .where((s) => s.userId.eq(user.id))
    .update({ revokedAt: new Date() });
  await db.orm.public.Session
    .where((s) => s.id.eq(currentSession.id))
    .update({ revokedAt: null });

  return NextResponse.json({ message: 'Все остальные сессии завершены' });
}