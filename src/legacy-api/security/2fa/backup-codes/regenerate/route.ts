// src/app/api/security/2fa/backup-codes/regenerate/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth/session';
import { verifyTotp, generateBackupCode, hashBackupCode } from '@/lib/auth/totp';

const schema = z.object({
  code: z.string().regex(/^\d{6}$/),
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
    return NextResponse.json({ error: 'Введите код' }, { status: 400 });
  }

  if (!verifyTotp(user.totpSecret, parsed.data.code)) {
    return NextResponse.json({ error: 'Неверный код' }, { status: 400 });
  }

  // Удаляем старые резервные коды
  await db.orm.public.BackupCode
    .where((c) => c.userId.eq(user.id))
    .delete();

  // Генерируем новые
  const plainCodes: string[] = [];
  for (let i = 0; i < 10; i++) {
    const code = generateBackupCode();
    plainCodes.push(code);
    await db.orm.public.BackupCode.create({
      userId: user.id,
      codeHash: await hashBackupCode(code),
    });
  }

  return NextResponse.json({ backupCodes: plainCodes });
}