import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth/session';
import { randomToken } from '@/lib/oidc';

const CODE_TTL = 10 * 60 * 1000;

async function loadClient(clientId: string) {
  return db.orm.public.OAuthClient.where((c) => c.clientId.eq(clientId)).first();
}

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const params = url.searchParams;
  const clientId = params.get('client_id') ?? '';
  const redirectUri = params.get('redirect_uri') ?? '';

  const client = await loadClient(clientId);
  if (!client || !client.redirectUris.includes(redirectUri)) {
    return NextResponse.json({ error: 'invalid_client' }, { status: 400 });
  }

  const result = await getSessionUser();
  const loginRedirect = `/login?returnTo=${encodeURIComponent(url.pathname + url.search)}`;
  if (!result) return NextResponse.redirect(new URL(loginRedirect, url.origin));

  // Показываем страницу согласия
  return NextResponse.redirect(
    new URL(`/oauth/consent?${params.toString()}`, url.origin)
  );
}

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const action = String(form.get('action') ?? '');
  const clientId = String(form.get('client_id') ?? '');
  const redirectUri = String(form.get('redirect_uri') ?? '');
  const state = String(form.get('state') ?? '');
  const scope = String(form.get('scope') ?? 'openid');
  const codeChallenge = String(form.get('code_challenge') ?? '') || null;
  const codeChallengeMethod = String(form.get('code_challenge_method') ?? '');

  const client = await loadClient(clientId);
  if (!client || !client.redirectUris.includes(redirectUri)) {
    return NextResponse.json({ error: 'invalid_client' }, { status: 400 });
  }

  if (action !== 'allow') {
    const fail = new URL(redirectUri);
    fail.searchParams.set('error', 'access_denied');
    if (state) fail.searchParams.set('state', state);
    return NextResponse.redirect(fail);
  }

  const result = await getSessionUser();
  if (!result) {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  if (codeChallenge && codeChallengeMethod !== 'S256') {
    return NextResponse.json({ error: 'invalid_request', error_description: 'S256 required' }, { status: 400 });
  }

  const code = randomToken(32);
  await db.orm.public.AuthorizationCode.create({
    code,
    clientId,
    userId: result.user.id,
    redirectUri,
    scopes: scope.split(' ').filter(Boolean),
    codeChallenge,
    expiresAt: new Date(Date.now() + CODE_TTL),
  });

  const ok = new URL(redirectUri);
  ok.searchParams.set('code', code);
  if (state) ok.searchParams.set('state', state);
  return NextResponse.redirect(ok);
}