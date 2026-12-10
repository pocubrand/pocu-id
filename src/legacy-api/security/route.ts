// src/app/api/security/password/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getSessionUser, createSession, setSessionCookie } from '@/lib/auth/session';
import { hashPassword, verifyPassword } from '@/lib/auth/password';

const schema = z.object({
  currentPassword: z.string().min(1, 'Введите текущий пароль'),
  newPassword: z
    .string()
    .min(10, 'Минимум 10 символов')
    .max(128)
    .regex(/[a-z]/, 'Нужна строчная буква')
    .regex(/[A-Z]/, 'Нужна заглавная буква')
    .regex(/[0-9]/, 'Нужна цифра'),
});

export async function POST(request: NextRequest) {
  const result = await getSessionUser();
  if (!result) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 });
  }
  const { user, session } = result;

  const body = await request.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Некорректные данные', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const { currentPassword, newPassword } = parsed.data;

  const ok = await verifyPassword(user.passwordHash, currentPassword);
  if (!ok) {
    return NextResponse.json(
      { error: 'Текущий пароль неверный' },
      { status: 401 }
    );
  }

  if (currentPassword === newPassword) {
    return NextResponse.json(
      { error: 'Новый пароль должен отличаться от текущего' },
      { status: 400 }
    );
  }

  const passwordHash = await hashPassword(newPassword);

  await db.orm.public.User
    .where((u) => u.id.eq(user.id))
    .update({ passwordHash });

  // Безопасность: отзываем все остальные сессии, оставляем текущую
  await db.orm.public.Session
    .where((s) => s.userId.eq(user.id))
    .where((s) => s.id.neq(session.id))
    .where((s) => s.revokedAt.isNull())
    .update({ revokedAt: new Date() });

  return NextResponse.json({ message: 'Пароль обновлён' });
}