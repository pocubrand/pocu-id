// src/app/api/notifications/route.ts
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth/session';

export async function GET() {
  const result = await getSessionUser();
  if (!result) return NextResponse.json({ error: 'Не авторизован' }, { status: 401 });

  const all = await db.orm.public.Notification
    .where((n) => n.userId.eq(result.user.id))
    .all();

  const items = all
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
    .slice(0, 50)
    .map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      body: n.body,
      read: !!n.readAt,
      createdAt: new Date(n.createdAt).toISOString(),
    }));

  const unread = items.filter((n) => !n.read).length;
  return NextResponse.json({ items, unread });
}