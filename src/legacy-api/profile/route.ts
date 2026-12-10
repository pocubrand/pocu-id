// src/app/api/profile/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth/session';

const updateSchema = z.object({
  displayName: z.string().min(1).max(50).nullable().optional(),
  username: z
    .string()
    .min(3)
    .max(30)
    .regex(/^[a-zA-Z0-9_]+$/, 'Только латиница, цифры и _')
    .toLowerCase()
    .optional(),
  avatarUrl: z.string().url().nullable().optional(),
});

export async function PATCH(request: NextRequest) {
  const result = await getSessionUser();
  if (!result) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 });
  }
  const { user } = result;

  const body = await request.json();
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Некорректные данные', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const data = parsed.data;

  // Проверка уникальности username (если меняется)
  if (data.username && data.username !== user.username) {
    const taken = await db.orm.public.User
      .where((u) => u.username.eq(data.username!))
      .first();
    if (taken) {
      return NextResponse.json(
        { error: 'Этот username уже занят' },
        { status: 409 }
      );
    }
  }

  const updated = await db.orm.public.User
    .where((u) => u.id.eq(user.id))
    .update(data);

  if (!updated) {
    return NextResponse.json({ error: 'Пользователь не найден' }, { status: 404 });
  }

  const { passwordHash: _, ...safe } = updated;
  return NextResponse.json({ user: safe });
}