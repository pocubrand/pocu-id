// src/app/api/notifications/read-all/route.ts
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth/session';

export async function POST() {
  const result = await getSessionUser();
  if (!result) return NextResponse.json({ error: 'Не авторизован' }, { status: 401 });

  await db.orm.public.Notification
    .where((n) => n.userId.eq(result.user.id))
    .update({ readAt: new Date() });

  return NextResponse.json({ message: 'Все уведомления прочитаны' });
}