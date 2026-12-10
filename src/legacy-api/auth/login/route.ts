// src/app/api/auth/login/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { verifyPassword } from '@/lib/auth/password';
import { loginSchema } from '@/lib/auth/schemas';
import { createSession, setSessionCookie } from '@/lib/auth/session';

const attempts = new Map<string, { count: number; resetAt: number }>();
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;

function rateLimit(ip: string): boolean {
  const now = Date.now();
  const rec = attempts.get(ip);
  if (!rec || now > rec.resetAt) {
    attempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  if (rec.count >= MAX_ATTEMPTS) return false;
  rec.count += 1;
  return true;
}

export async function POST(request: NextRequest) {
  try {
    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
    const userAgent = request.headers.get('user-agent') ?? null;

    if (!rateLimit(ip)) {
      return NextResponse.json(
        { error: 'Слишком много попыток входа. Повторите позже.' },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Некорректные данные', details: parsed.error.flatten().fieldErrors },
        { status: 400 }
      );
    }

    const { email, password } = parsed.data;

    const user = await db.orm.public.User
      .where((u) => u.email.eq(email))
      .first();

    if (!user) {
      return NextResponse.json(
        { error: 'Неверный email или пароль' },
        { status: 401 }
      );
    }

    const ok = await verifyPassword(user.passwordHash, password);

    await db.orm.public.LoginHistory.create({
      userId: user.id,
      ipAddress: ip,
      userAgent,
      success: ok,
    });

    if (!ok) {
      return NextResponse.json(
        { error: 'Неверный email или пароль' },
        { status: 401 }
      );
    }

    // ─── 2FA: если включена, выдаём временный токен, сессию НЕ создаём ───
    if (user.totpEnabled) {
      const token = crypto.randomUUID();
      await db.orm.public.TwoFactorToken.create({
        id: token,
        userId: user.id,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000), // 5 минут
      });
      return NextResponse.json({ requires2fa: true, token });
    }

    // ─── Без 2FA: обычный вход ───
    const previous = await db.orm.public.LoginHistory
      .where((h) => h.userId.eq(user.id))
      .all();
    const successful = previous.filter((p) => p.success);
    const isNewLocation =
      successful.length > 1 && !successful.some((p) => p.ipAddress === ip);

    if (isNewLocation) {
      const settings = await db.orm.public.UserSettings
        .where((s) => s.userId.eq(user.id))
        .first();
      if (settings?.securityNotifications ?? true) {
        await db.orm.public.Notification.create({
          userId: user.id,
          type: 'security',
          title: 'Вход с нового местоположения',
          body: `Выполнен вход с IP ${ip}. Если это были не вы, смените пароль.`,
        });
      }
    }

    const oldSessions = await db.orm.public.Session
      .where((s) => s.userId.eq(user.id))
      .all();

    for (const s of oldSessions) {
      if (!s.revokedAt) {
        await db.orm.public.Session
          .where((x) => x.id.eq(s.id))
          .update({ revokedAt: new Date() });
      }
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
    console.error('[login]', error);
    return NextResponse.json(
      { error: 'Внутренняя ошибка сервера' },
      { status: 500 }
    );
  }
}