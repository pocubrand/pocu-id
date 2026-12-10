import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { verifyAccessToken } from '@/lib/oidc';

export async function GET(request: NextRequest) {
  const auth = request.headers.get('authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return NextResponse.json({ error: 'invalid_token' }, { status: 401 });
  try {
    const { sub, scope } = await verifyAccessToken(auth.slice(7));
    const user = await db.orm.public.User.where((u) => u.id.eq(sub)).first();
    if (!user) return NextResponse.json({ error: 'invalid_token' }, { status: 401 });

    const scopes = scope.split(' ');
    const out: Record<string, unknown> = { sub: user.id };
    if (scopes.includes('profile')) {
      out.preferred_username = user.username;
      if (user.displayName) out.name = user.displayName;
      if (user.avatarUrl) out.picture = user.avatarUrl;
    }
    if (scopes.includes('email')) {
      out.email = user.email;
      out.email_verified = !!user.emailVerified;
    }
    return NextResponse.json(out);
  } catch {
    return NextResponse.json({ error: 'invalid_token' }, { status: 401 });
  }
}