// src/app/api/apps/[slug]/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth/session';
import { findProduct } from '@/lib/pocu-products';

// Подключить (демо — без реального OAuth)
export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const result = await getSessionUser();
  if (!result) return NextResponse.json({ error: 'Не авторизован' }, { status: 401 });

  const product = findProduct(slug);
  if (!product) return NextResponse.json({ error: 'Продукт не найден' }, { status: 404 });

  if (product.status !== 'available') {
    return NextResponse.json(
      { error: 'Продукт ещё в разработке' },
      { status: 400 }
    );
  }

  const allUserApps = await db.orm.public.ConnectedApp
    .where((c) => c.userId.eq(result.user.id))
    .all();
  const existing = allUserApps.find((c) => c.appSlug === slug) ?? null;

  if (existing) {
    if (existing.revokedAt) {
      await db.orm.public.ConnectedApp
        .where((c) => c.id.eq(existing.id))
        .update({ revokedAt: null });
    }
    return NextResponse.json({ message: 'Уже подключено' });
  }

  await db.orm.public.ConnectedApp.create({
    userId: result.user.id,
    appSlug: slug,
    scopes: [...product.scopes],
  });

  await db.orm.public.Notification.create({
    userId: result.user.id,
    type: 'system',
    title: `Подключено приложение ${product.name}`,
    body: `Вы предоставили доступ к: ${product.scopes.join(', ')}.`,
  });

  return NextResponse.json({ message: 'Подключено' });
}

// Отозвать доступ
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const result = await getSessionUser();
  if (!result) return NextResponse.json({ error: 'Не авторизован' }, { status: 401 });

  const allUserApps = await db.orm.public.ConnectedApp
    .where((c) => c.userId.eq(result.user.id))
    .all();
  const existing =
    allUserApps.find((c) => c.appSlug === slug && !c.revokedAt) ?? null;

  if (!existing) return NextResponse.json({ error: 'Не подключено' }, { status: 404 });

  await db.orm.public.ConnectedApp
    .where((c) => c.id.eq(existing.id))
    .update({ revokedAt: new Date() });

  return NextResponse.json({ message: 'Доступ отозван' });
}