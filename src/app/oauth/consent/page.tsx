'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { User } from '@supabase/supabase-js';
import { getSupabaseBrowser } from '@/lib/supabase-browser';

const APPLICATIONS: Record<string, { name: string; description: string }> = {
  'pocu-music-prod': {
    name: 'Pocu Music',
    description: 'Музыкальный сервис Pocu',
  },
  'pocu-market-prod': {
    name: 'Pocu Market',
    description: 'Маркетплейс цифровых услуг Pocu',
  },
};

const PERMISSION_LABELS: Record<string, string> = {
  openid: 'Подтверждение вашей личности',
  profile: 'Имя пользователя и аватар',
  email: 'Адрес электронной почты',
};

function ConsentContent() {
  const params = useSearchParams();
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [busy, setBusy] = useState(false);
  const [silentChecking, setSilentChecking] = useState(true);
  const [error, setError] = useState('');

  const clientId = params.get('client_id') ?? '';
  const redirectUri = params.get('redirect_uri') ?? '';
  const state = params.get('state') ?? '';
  const scope = params.get('scope') ?? 'openid profile email';
  const challenge = params.get('code_challenge') ?? '';
  const method = params.get('code_challenge_method') ?? '';
  const nonce = params.get('nonce') ?? '';
  const application = APPLICATIONS[clientId] ?? {
    name: 'Стороннее приложение',
    description: 'Приложение запрашивает подключение к вашему Pocu ID',
  };
  const permissions = [...new Set(scope.split(/\s+/).filter(Boolean))]
    .map((permission) => PERMISSION_LABELS[permission] ?? `Дополнительное разрешение: ${permission}`);

  useEffect(() => {
    let active = true;
    getSupabaseBrowser().auth.getUser().then(({ data }) => {
      if (!active) return;
      if (!data.user) {
        const next = window.location.pathname + window.location.search;
        router.push('/login/?next=' + encodeURIComponent(next));
      } else {
        setUser(data.user);
      }
    });
    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    if (!user) return;
    let active = true;

    async function checkSavedConsent() {
      try {
        const { data: { session } } = await getSupabaseBrowser().auth.getSession();
        if (!session) throw new Error('Сессия истекла.');
        const response = await fetch('https://tpkirrvhojtukzldalvj.supabase.co/functions/v1/pocu-id-oidc/authorize', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + session.access_token,
          },
          body: JSON.stringify({
            action: 'check',
            client_id: clientId,
            redirect_uri: redirectUri,
            state,
            scope,
            code_challenge: challenge,
            code_challenge_method: method,
            nonce,
          }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error_description || result.error || 'Не удалось проверить разрешение.');
        if (result.consent_required) {
          if (active) setSilentChecking(false);
          return;
        }

        const approved = new URL(result.redirect_to);
        const expected = new URL(redirectUri);
        if (approved.origin !== expected.origin || approved.pathname !== expected.pathname) {
          throw new Error('Сервер вернул неожиданный адрес возврата.');
        }
        if (active) window.location.replace(approved.toString());
      } catch {
        // Fail closed: on a check error, keep the explicit consent screen available.
        if (active) {
          setError('Не удалось проверить сохранённое разрешение. Подтвердите подключение ещё раз.');
          setSilentChecking(false);
        }
      }
    }

    checkSavedConsent();
    return () => {
      active = false;
    };
  }, [user, clientId, redirectUri, state, scope, challenge, method, nonce]);

  async function decide(allow: boolean) {
    if (!allow) {
      setBusy(true);
      setError('');
      try {
        const { data: { session } } = await getSupabaseBrowser().auth.getSession();
        if (!session) throw new Error('Сессия истекла. Войдите в аккаунт ещё раз.');
        const response = await fetch('https://tpkirrvhojtukzldalvj.supabase.co/functions/v1/pocu-id-oidc/authorize', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + session.access_token,
          },
          body: JSON.stringify({ action: 'deny', client_id: clientId, redirect_uri: redirectUri, state }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Не удалось отменить подключение.');
        const denied = new URL(result.redirect_to);
        const expected = new URL(redirectUri);
        if (denied.origin !== expected.origin || denied.pathname !== expected.pathname) {
          throw new Error('Некорректный адрес возврата.');
        }
        window.location.href = denied.toString();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Не удалось отменить подключение.');
        setBusy(false);
      }
      return;
    }

    if (!user || !redirectUri || !clientId) {
      setError('Не удалось проверить запрос приложения.');
      return;
    }

    let target: URL;
    try {
      target = new URL(redirectUri);
    } catch {
      setError('Некорректный адрес возврата приложения.');
      return;
    }
    if (target.protocol !== 'https:' && target.hostname !== 'localhost') {
      setError('Разрешены только HTTPS-адреса возврата.');
      return;
    }
    if (!challenge || method !== 'S256') {
      setError('Приложение должно использовать PKCE S256.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const { data: { session } } = await getSupabaseBrowser().auth.getSession();
      if (!session) {
        const next = window.location.pathname + window.location.search;
        router.push('/login/?next=' + encodeURIComponent(next));
        return;
      }
      const response = await fetch('https://tpkirrvhojtukzldalvj.supabase.co/functions/v1/pocu-id-oidc/authorize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.access_token,
        },
        body: JSON.stringify({
          action: 'allow',
          client_id: clientId,
          redirect_uri: redirectUri,
          state,
          scope,
          code_challenge: challenge,
          code_challenge_method: method,
          nonce,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error_description || result.error || 'Не удалось подключить приложение.');
      const approved = new URL(result.redirect_to);
      if (approved.origin !== target.origin || approved.pathname !== target.pathname) {
        throw new Error('Сервер вернул неожиданный адрес возврата.');
      }
      window.location.href = approved.toString();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка авторизации.');
      setBusy(false);
    }
  }

  if (silentChecking) {
    return <main className="min-h-dvh flex items-center justify-center px-4 py-10 text-sm text-[var(--color-pocu-muted)]">Проверяем сохранённое разрешение…</main>;
  }

  return (
    <main className="min-h-dvh flex items-center justify-center px-4 py-10">
      <section className="glass-card w-full max-w-lg">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/[0.1] bg-white/[0.05] text-lg font-bold">
            P
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold">{application.name}</div>
            <div className="text-xs text-[var(--color-pocu-muted)]">{application.description}</div>
          </div>
        </div>

        <div className="mb-2 text-[10px] font-semibold uppercase tracking-[.18em] text-[var(--color-pocu-muted)]">
          Pocu ID
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">Подключить приложение?</h1>
        <p className="my-4 text-sm leading-6 text-[var(--color-pocu-muted)]">
          {application.name} хочет подключиться к вашему аккаунту Pocu ID.
          Проверьте, какие данные будут доступны приложению.
        </p>

        <div className="space-y-4 rounded-xl border border-white/[0.07] p-4">
          <div>
            <div className="mb-2 text-xs font-medium text-[var(--color-pocu-muted)]">Приложение</div>
            <div className="text-sm font-semibold">{application.name}</div>
          </div>
          <div>
            <div className="mb-2 text-xs font-medium text-[var(--color-pocu-muted)]">Запрашиваемые разрешения</div>
            {permissions.length > 0 ? (
              <ul className="space-y-2 text-sm">
                {permissions.map((permission) => (
                  <li key={permission} className="flex items-center gap-2">
                    <span className="text-emerald-400" aria-hidden="true">✓</span>
                    <span>{permission}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[var(--color-pocu-muted)]">Дополнительные данные не запрашиваются.</p>
            )}
          </div>
        </div>

        {user && (
          <p className="mt-4 text-xs text-[var(--color-pocu-muted)]">
            Вы вошли в Pocu ID как <span className="font-medium text-white">{user.email}</span>
          </p>
        )}
        {error && <p role="alert" className="my-4 text-sm text-red-300">{error}</p>}

        <div className="mt-6 flex gap-3">
          <button onClick={() => decide(true)} disabled={busy || !user} className="btn-primary">
            {busy ? 'Подключаем…' : 'Разрешить доступ'}
          </button>
          <button
            onClick={() => decide(false)}
            disabled={busy}
            className="rounded-xl border border-white/[0.1] px-4 text-sm"
          >
            Не разрешать
          </button>
        </div>
        <p className="mt-4 text-center text-[11px] leading-5 text-[var(--color-pocu-muted)]">
          Вы можете отозвать доступ приложения в настройках Pocu ID.
        </p>
      </section>
    </main>
  );
}

export default function ConsentPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh flex items-center justify-center">Загрузка…</div>}>
      <ConsentContent />
    </Suspense>
  );
}
