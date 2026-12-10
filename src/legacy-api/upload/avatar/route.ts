// src/app/api/upload/avatar/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { getSessionUser } from '@/lib/auth/session';
import { db } from '@/lib/db';

const BUCKET = 'avatars'; // ← поменяй, если твой бакет называется иначе

export async function POST(request: NextRequest) {
  try {
    // Проверка env на старте — чтобы сразу видеть, если что-то не задано
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      console.error('[upload/avatar] Не заданы SUPABASE_URL или SUPABASE_SERVICE_ROLE_KEY');
      return NextResponse.json(
        { error: 'Сервер не настроен: отсутствуют ключи Supabase' },
        { status: 500 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();

    const result = await getSessionUser();
    if (!result) {
      return NextResponse.json({ error: 'Не авторизован' }, { status: 401 });
    }
    const { user } = result;

    const formData = await request.formData();
    const file = formData.get('file') as File | null;

    if (!file) {
      return NextResponse.json({ error: 'Файл не передан' }, { status: 400 });
    }
    if (!file.type.startsWith('image/')) {
      return NextResponse.json(
        { error: 'Можно загружать только изображения' },
        { status: 400 }
      );
    }
    if (file.size > 2 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'Максимальный размер — 2 МБ' },
        { status: 400 }
      );
    }

    const ext = (file.name.split('.').pop() || 'png').toLowerCase();
    const path = `pocu-id/avatars/${user.id}.${ext}`;

    // File → ArrayBuffer (надёжнее в Node.js, чем передавать File напрямую)
    const arrayBuffer = await file.arrayBuffer();

    const { error } = await supabaseAdmin.storage
      .from(BUCKET)
      .upload(path, arrayBuffer, {
        upsert: true,
        contentType: file.type,
        cacheControl: '3600',
      });

    if (error) {
      console.error('[upload/avatar] Supabase error:', error);
      return NextResponse.json(
        { error: `Ошибка хранилища: ${error.message}` },
        { status: 500 }
      );
    }

    const { data } = supabaseAdmin.storage.from(BUCKET).getPublicUrl(path);

    // Небольшой cache-busting, чтобы браузер не показывал старый аватар
    const publicUrl = `${data.publicUrl}?v=${Date.now()}`;

    await db.orm.public.User
      .where((u) => u.id.eq(user.id))
      .update({ avatarUrl: publicUrl });

    return NextResponse.json({ avatarUrl: publicUrl });
  } catch (err) {
    console.error('[upload/avatar] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Внутренняя ошибка сервера' },
      { status: 500 }
    );
  }
}