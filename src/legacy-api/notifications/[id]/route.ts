// src/app/api/notifications/[id]/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth/session';

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const result = await getSessionUser();
  if (!result) return NextResponse.json({ error: 'Не авторизован' }, { status: 401 });

  const target = await db.orm.public.Notification
    .where((n) => n.id.eq(id))
    .first();

  if (!target || target.userId !== result.user.id) {
    return NextResponse.json({ error: 'Не найдено' }, { status: 404 });
  }

  if (!target.readAt) {
    await db.orm.public.Notification
      .where((n) => n.id.eq(id))
      .update({ readAt: new Date() });
  }

  return NextResponse.json({ message: 'OK' });
}