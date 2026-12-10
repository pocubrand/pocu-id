// src/app/api/apps/route.ts
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth/session';
import { POCU_PRODUCTS } from '@/lib/pocu-products';

export async function GET() {
  const result = await getSessionUser();
  if (!result) return NextResponse.json({ error: 'Не авторизован' }, { status: 401 });

  const allConnected = await db.orm.public.ConnectedApp
    .where((c) => c.userId.eq(result.user.id))
    .all();
  const connected = allConnected.filter((c) => !c.revokedAt);

  const connectedMap = new Map(connected.map((c) => [c.appSlug, c]));

  const apps = POCU_PRODUCTS.map((p) => {
    const c = connectedMap.get(p.slug);
    return {
      ...p,
      connected: !!c,
      scopes: c?.scopes ?? [],
      connectedAt: c ? new Date(c.connectedAt).toISOString() : null,
    };
  });

  return NextResponse.json({ apps });
}