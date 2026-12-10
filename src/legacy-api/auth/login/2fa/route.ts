// src/app/api/auth/login/2fa/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { verifyTotp, verifyBackupCode } from '@/lib/auth/totp';
import { createSession, setSessionCookie } from '@/lib/auth/session';

const schema = z.object({
  token: z.string().min(1),
  code: z.string().min(6).max(20),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Некорректные данные' },
        { status: 400 }
      );
    }

    const { token, code } = parsed.data;

    const temp = await db.orm.public.TwoFactorToken
      .where((t) => t.id.eq(token))
      .first();

    if (!temp || temp.usedAt || new Date(temp.expiresAt) < new Date()) {
      return NextResponse.json(
        { error: 'Сессия входа истекла. Войдите заново.' },
        { status: 401 }
      );
    }

    const user = await db.orm.public.User
      .where((u) => u.id.eq(temp.userId))
      .first();

    if (!user || !user.totpEnabled || !user.totpSecret) {
      return NextResponse.json({ error: 'Ошибка состояния' }, { status: 400 });
    }

    // Пробуем TOTP
    let ok = /^\d{6}$/.test(code) && verifyTotp(user.totpSecret, code);
    let usedBackupCode = false;

    // Если не TOTP — пробуем резервный код
    if (!ok) {
      const codes = await db.orm.public.BackupCode
        .where((c) => c.userId.eq(user.id))
        .all();
      const unused = codes.filter((c) => !c.usedAt);
      for (const c of unused) {
        if (await verifyBackupCode(c.codeHash, code)) {
          await db.orm.public.BackupCode
            .where((x) => x.id.eq(c.id))
            .update({ usedAt: new Date() });
          ok = true;
          usedBackupCode = true;
          break;
        }
      }
    }

    if (!ok) {
      return NextResponse.json({ error: 'Неверный код' }, { status: 401 });
    }

    // Помечаем токен использованным
    await db.orm.public.TwoFactorToken
      .where((t) => t.id.eq(token))
      .update({ usedAt: new Date() });

    // Записываем в историю успешный вход
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
    const userAgent = request.headers.get('user-agent') ?? null;

    await db.orm.public.LoginHistory.create({
      userId: user.id,
      ipAddress: ip,
      userAgent,
      success: true,
    });

    if (usedBackupCode) {
      const remaining = (await db.orm.public.BackupCode
        .where((c) => c.userId.eq(user.id))
        .all()).filter((c) => !c.usedAt).length;
      await db.orm.public.Notification.create({
        userId: user.id,
        type: 'security',
        title: 'Использован резервный код',
        body: `Осталось ${remaining} резервных кодов. Рекомендуем перевыпустить их.`,
      });
    }

    const sessionId = await createSession(user.id, {
      userAgent: userAgent ?? undefined,
      ipAddress: ip,
    });
    await setSessionCookie(sessionId);

    return NextResponse.json({
      message: 'Вход выполнен',
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        displayName: user.displayName,
      },
    });
  } catch (error) {
    console.error('[login/2fa]', error);
    return NextResponse.json(
      { error: 'Внутренняя ошибка сервера' },
      { status: 500 }
    );
  }
}