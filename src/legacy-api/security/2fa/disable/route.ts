// src/app/api/security/2fa/disable/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth/session';
import { verifyTotp } from '@/lib/auth/totp';

const schema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Введите 6 цифр'),
});

export async function POST(request: NextRequest) {
  const result = await getSessionUser();
  if (!result) return NextResponse.json({ error: 'Не авторизован' }, { status: 401 });
  const { user } = result;

  if (!user.totpEnabled || !user.totpSecret) {
    return NextResponse.json({ error: '2FA не включена' }, { status: 400 });
  }

  const body = await request.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Введите 6-значный код из приложения' },
      { status: 400 }
    );
  }

  if (!verifyTotp(user.totpSecret, parsed.data.code)) {
    return NextResponse.json({ error: 'Неверный код' }, { status: 400 });
  }

  await db.orm.public.User
    .where((u) => u.id.eq(user.id))
    .update({ totpEnabled: false, totpSecret: null });

  // Удаляем все резервные коды — после отключения 2FA они недействительны
  const staleCodes = await db.orm.public.BackupCode
    .where((c) => c.userId.eq(user.id))
    .all();
  for (const s of staleCodes) {
    await db.orm.public.BackupCode
      .where((c) => c.id.eq(s.id))
      .delete();
  }

  await db.orm.public.Notification.create({
    userId: user.id,
    type: 'security',
    title: 'Двухфакторная аутентификация отключена',
    body: 'Рекомендуем включить её снова для защиты аккаунта.',
  });

  return NextResponse.json({ message: '2FA отключена' });
}