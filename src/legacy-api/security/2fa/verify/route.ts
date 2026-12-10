// src/app/api/security/2fa/verify/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth/session';
import {
  verifyTotp,
  generateBackupCode,
  hashBackupCode,
} from '@/lib/auth/totp';

const schema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Введите 6 цифр'),
});

export async function POST(request: NextRequest) {
  const result = await getSessionUser();
  if (!result) return NextResponse.json({ error: 'Не авторизован' }, { status: 401 });
  const { user } = result;

  if (!user.totpSecret) {
    return NextResponse.json(
      { error: 'Сначала начните настройку 2FA' },
      { status: 400 }
    );
  }

  const body = await request.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Некорректные данные', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  if (!verifyTotp(user.totpSecret, parsed.data.code)) {
    return NextResponse.json(
      { error: 'Неверный код. Проверьте время на устройстве.' },
      { status: 400 }
    );
  }

  // Включаем 2FA и генерируем 10 резервных кодов
  // Сначала стираем любые старые коды (на случай прерванной настройки)
  const staleCodes = await db.orm.public.BackupCode
    .where((c) => c.userId.eq(user.id))
    .all();
  for (const s of staleCodes) {
    await db.orm.public.BackupCode
      .where((c) => c.id.eq(s.id))
      .delete();
  }

  const plainCodes: string[] = [];
  for (let i = 0; i < 10; i++) {
    const code = generateBackupCode();
    plainCodes.push(code);
    await db.orm.public.BackupCode.create({
      userId: user.id,
      codeHash: await hashBackupCode(code),
    });
  }

  await db.orm.public.User
    .where((u) => u.id.eq(user.id))
    .update({ totpEnabled: true });

  await db.orm.public.Notification.create({
    userId: user.id,
    type: 'security',
    title: 'Двухфакторная аутентификация включена',
    body: 'Теперь при входе потребуется код из приложения-аутентификатора.',
  });

  return NextResponse.json({
    message: '2FA включена',
    backupCodes: plainCodes, // ← показываем ОДИН раз, больше не вернём
  });
}