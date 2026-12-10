import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { signAccessToken, signIdToken, signRefreshToken, verifyPkceS256 } from '@/lib/oidc';

function err(status: number, code: string, description?: string) {
  return NextResponse.json({ error: code, error_description: description }, { status });
}

async function authenticateClient(request: NextRequest, body: FormData) {
  const auth = request.headers.get('authorization');
  let clientId = '';
  let clientSecret: string | null = null;
  if (auth?.startsWith('Basic ')) {
    const [id, secret] = Buffer.from(auth.slice(6), 'base64').toString().split(':');
    clientId = id; clientSecret = secret ?? '';
  } else {
    clientId = String(body.get('client_id') ?? '');
    clientSecret = (body.get('client_secret') as string) ?? null;
  }
  if (!clientId) return null;
  const client = await db.orm.public.OAuthClient.where((c) => c.clientId.eq(clientId)).first();
  if (!client) return null;
  if (!client.isPublic) {
    if (!clientSecret || !client.clientSecret) return null;
    // Прямое сравнение (для внутреннего OIDC-провайдера — приемлемо)
    if (client.clientSecret !== clientSecret) return null;
  }
  return client;
}

export async function POST(request: NextRequest) {
  const contentType = request.headers.get('content-type') ?? '';
  let body: FormData;
  if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
    body = await request.formData();
  } else {
    return err(400, 'invalid_request', 'expected form data');
  }

  const grantType = String(body.get('grant_type') ?? '');
  const client = await authenticateClient(request, body);
  if (!client) return err(401, 'invalid_client');

  if (grantType === 'authorization_code') {
    const code = String(body.get('code') ?? '');
    const redirectUri = String(body.get('redirect_uri') ?? '');
    const codeVerifier = String(body.get('code_verifier') ?? '') || null;

    const record = await db.orm.public.AuthorizationCode.where((c) => c.code.eq(code)).first();
    if (!record) return err(400, 'invalid_grant', 'code not found');
    if (record.usedAt) return err(400, 'invalid_grant', 'code used');
    if (new Date(record.expiresAt) < new Date()) return err(400, 'invalid_grant', 'code expired');
    if (record.clientId !== client.clientId) return err(400, 'invalid_grant', 'client mismatch');
    if (record.redirectUri !== redirectUri) return err(400, 'invalid_grant', 'redirect_uri mismatch');

    if (record.codeChallenge) {
      if (!codeVerifier) return err(400, 'invalid_grant', 'code_verifier required');
      if (!verifyPkceS256(codeVerifier, record.codeChallenge)) return err(400, 'invalid_grant', 'pkce failed');
    }

    await db.orm.public.AuthorizationCode.where((c) => c.code.eq(code)).update({ usedAt: new Date() });

    const user = await db.orm.public.User.where((u) => u.id.eq(record.userId)).first();
    if (!user) return err(400, 'invalid_grant');

    const scope = record.scopes.join(' ');
    const [accessToken, idToken, refreshToken] = await Promise.all([
      signAccessToken({ sub: user.id, aud: client.clientId, scope }),
      signIdToken({
        sub: user.id,
        aud: client.clientId,
        email: user.email,
        email_verified: !!user.emailVerified,
        username: user.username,
        display_name: user.displayName,
        avatar_url: user.avatarUrl,
      }),
      signRefreshToken({ sub: user.id, aud: client.clientId }),
    ]);

    return NextResponse.json({
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: 3600,
      id_token: idToken,
      refresh_token: refreshToken,
      scope,
    });
  }

  if (grantType === 'refresh_token') {
    const refresh = String(body.get('refresh_token') ?? '');
    // Простейшая проверка: подписываем новый access (для продакшена — нормальный разбор refresh)
    // Возвращаем ошибку, чтобы не усложнять сейчас
    return err(400, 'invalid_grant', 'refresh not implemented yet');
  }

  return err(400, 'unsupported_grant_type');
}