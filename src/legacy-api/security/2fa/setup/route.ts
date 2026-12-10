// src/app/api/security/2fa/setup/route.ts
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth/session';
import { generateSecret, getOtpauthUri } from '@/lib/auth/totp';

export async function POST() {
  const result = await getSessionUser();
  if (!result) return NextResponse.json({ error: 'Не авторизован' }, { status: 401 });
  const { user } = result;

  if (user.totpEnabled) {
    return NextResponse.json(
      { error: '2FA уже включена. Сначала отключите текущую.' },
      { status: 400 }
    );
  }

  const secret = generateSecret();

  // Временно сохраняем в totpSecret, но НЕ включаем (totpEnabled остаётся false)
  await db.orm.public.User
    .where((u) => u.id.eq(user.id))
    .update({ totpSecret: secret });

  return NextResponse.json({
    secret,
    otpauthUri: getOtpauthUri(user.email, secret),
  });
}