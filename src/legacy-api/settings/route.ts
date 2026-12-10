// src/app/api/settings/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth/session';

const schema = z.object({
  theme: z.enum(['dark', 'light', 'system']).optional(),
  language: z.enum(['ru', 'en']).optional(),
  emailNotifications: z.boolean().optional(),
  securityNotifications: z.boolean().optional(),
  profileVisibility: z.enum(['public', 'private']).optional(),
});

async function ensureSettings(userId: string) {
  const existing = await db.orm.public.UserSettings
    .where((s) => s.userId.eq(userId))
    .first();
  if (existing) return existing;
  return db.orm.public.UserSettings.create({ userId });
}

export async function GET() {
  const result = await getSessionUser();
  if (!result) return NextResponse.json({ error: 'Не авторизован' }, { status: 401 });

  const s = await ensureSettings(result.user.id);
  return NextResponse.json({
    settings: {
      theme: s.theme,
      language: s.language,
      emailNotifications: s.emailNotifications,
      securityNotifications: s.securityNotifications,
      profileVisibility: s.profileVisibility,
      deleteRequestedAt: s.deleteRequestedAt
        ? new Date(s.deleteRequestedAt).toISOString()
        : null,
    },
  });
}

export async function PATCH(request: NextRequest) {
  const result = await getSessionUser();
  if (!result) return NextResponse.json({ error: 'Не авторизован' }, { status: 401 });

  const body = await request.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Некорректные данные', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  await ensureSettings(result.user.id);
  await db.orm.public.UserSettings
    .where((s) => s.userId.eq(result.user.id))
    .update(parsed.data);

  return NextResponse.json({ message: 'Сохранено' });
}