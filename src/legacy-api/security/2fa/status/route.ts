// src/app/api/security/2fa/status/route.ts
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth/session';

export async function GET() {
  const result = await getSessionUser();
  if (!result) return NextResponse.json({ error: 'Не авторизован' }, { status: 401 });
  const { user } = result;

  const allCodes = await db.orm.public.BackupCode
    .where((c) => c.userId.eq(user.id))
    .all();
  const unusedCodes = allCodes.filter((c) => !c.usedAt).length;

  return NextResponse.json({
    enabled: user.totpEnabled,
    backupCodesRemaining: unusedCodes,
  });
}