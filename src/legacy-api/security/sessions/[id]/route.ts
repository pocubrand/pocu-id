// src/app/api/security/sessions/[id]/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth/session';

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const result = await getSessionUser();
  if (!result) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 });
  }
  const { user, session: currentSession } = result;

  if (id === currentSession.id) {
    return NextResponse.json(
      { error: 'Нельзя завершить текущую сессию. Используйте «Выйти».' },
      { status: 400 }
    );
  }

  const target = await db.orm.public.Session
    .where((s) => s.id.eq(id))
    .first();

  if (!target || target.userId !== user.id) {
    return NextResponse.json({ error: 'Сессия не найдена' }, { status: 404 });
  }

  if (!target.revokedAt) {
    await db.orm.public.Session
      .where((s) => s.id.eq(id))
      .update({ revokedAt: new Date() });
  }

  return NextResponse.json({ message: 'Сессия завершена' });
}