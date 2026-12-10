// src/app/api/auth/me/route.ts
import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth/session';

export async function GET() {
  const result = await getSessionUser();
  if (!result) {
    return NextResponse.json({ error: 'Не авторизован' }, { status: 401 });
  }
  const { user } = result;
  return NextResponse.json({
    user: {
      id: user.id,
      email: user.email,
      username: user.username,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      createdAt: user.createdAt,
    },
  });
}