// src/app/api/auth/register/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { hashPassword } from '@/lib/auth/password';
import { registerSchema } from '@/lib/auth/schemas';

export async function POST(request: NextRequest) {
  try {
    // 1. Разбираем тело запроса
    const body = await request.json();

    // 2. Валидируем через Zod
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'Некорректные данные',
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const { email, username, password, displayName } = parsed.data;

    // 3. Проверяем, что email и username не заняты (Prisma 8 синтаксис)
    const existingEmail = await db.orm.public.User
      .where((u) => u.email.eq(email))
      .first();

    const existingUsername = await db.orm.public.User
      .where((u) => u.username.eq(username))
      .first();

    if (existingEmail || existingUsername) {
      const field = existingEmail ? 'email' : 'username';
      return NextResponse.json(
        { error: `Этот ${field} уже занят` },
        { status: 409 }
      );
    }

    // 4. Хэшируем пароль (Argon2id)
    const passwordHash = await hashPassword(password);

    // 5. Создаём пользователя
    const user = await db.orm.public.User.create({
      email,
      username,
      passwordHash,
      displayName: displayName ?? null,
    });

    // Welcome-уведомление и дефолтные настройки
    await Promise.all([
      db.orm.public.Notification.create({
        userId: user.id,
        type: 'system',
        title: 'Добро пожаловать в Pocu ID',
        body: 'Аккаунт создан.',
      }),
      db.orm.public.UserSettings.create({ userId: user.id }),
    ]);

    // 6. Убираем хэш пароля из ответа
    const { passwordHash: _hash, ...safeUser } = user;

    return NextResponse.json(
      {
        message: 'Пользователь создан',
        user: safeUser,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('[register]', error);
    return NextResponse.json(
      { error: 'Внутренняя ошибка сервера' },
      { status: 500 }
    );
  }
}