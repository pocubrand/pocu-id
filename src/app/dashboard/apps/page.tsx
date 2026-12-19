'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getSupabaseBrowser } from '@/lib/supabase-browser';

type App = {
  id: string;
  app_slug: string;
  scopes: string[];
  connected_at: string;
};

const APPLICATIONS: Record<string, { name: string; description: string; monogram: string }> = {
  'pocu-music-prod': {
    name: 'Pocu Music',
    description: 'Музыкальный сервис Pocu',
    monogram: 'M',
  },
  'pocu-market-prod': {
    name: 'Pocu Market',
    description: 'Маркетплейс цифровых услуг Pocu',
    monogram: 'P',
  },
};

const PERMISSION_LABELS: Record<string, string> = {
  openid: 'Подтверждение личности',
  profile: 'Имя и аватар',
  email: 'Электронная почта',
};

function getApplication(slug: string) {
  return APPLICATIONS[slug] ?? {
    name: 'Стороннее приложение',
    description: 'Подключённое приложение',
    monogram: 'A',
  };
}

export default function AppsPage() {
  const router = useRouter();
  const [apps, setApps] = useState<App[] | null>(null);
  const [error, setError] = useState('');
  const [revokingId, setRevokingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const client = getSupabaseBrowser();
    client.auth.getUser().then(async ({ data: { user } }) => {
      if (!active) return;
      if (!user) {
        router.replace('/login');
        return;
      }
      const { data, error: queryError } = await client
        .from('pocu_id_connected_apps')
        .select('id,app_slug,scopes,connected_at')
        .eq('user_id', user.id)
        .is('revoked_at', null)
        .order('connected_at', { ascending: false });
      if (!active) return;
      if (queryError) setError('Не удалось загрузить список приложений. Попробуйте обновить страницу.');
      setApps(data ?? []);
    });
    return () => {
      active = false;
    };
  }, [router]);

  async function revoke(id: string) {
    if (revokingId) return;
    setRevokingId(id);
    setError('');
    const { error: revokeError } = await getSupabaseBrowser()
      .from('pocu_id_connected_apps')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', id);
    if (revokeError) {
      setError('Не удалось отозвать доступ. Попробуйте ещё раз.');
    } else {
      setApps((current) => current?.filter((app) => app.id !== id) ?? []);
    }
    setRevokingId(null);
  }

  if (!apps) {
    return <div className="h-48 animate-pulse rounded-2xl bg-white/[0.03]" />;
  }

  return (
    <div className="fade-up">
      <div className="mb-8">
        <div className="mb-2 text-[10px] font-semibold uppercase tracking-[.18em] text-[var(--color-pocu-muted)]">
          Ваш аккаунт
        </div>
        <h1 className="text-3xl font-semibold tracking-tight">Подключённые приложения</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--color-pocu-muted)]">
          Здесь отображаются сервисы, которым вы разрешили использовать данные вашего Pocu ID.
          В любой момент вы можете отозвать доступ.
        </p>
      </div>

      {error && <p role="alert" className="mb-4 text-sm text-red-300">{error}</p>}

      <section className="glass-card !p-5 sm:!p-6">
        {apps.length ? (
          <div className="space-y-0">
            {apps.map((app) => {
              const application = getApplication(app.app_slug);
              const permissions = [...new Set(app.scopes)]
                .map((scope) => PERMISSION_LABELS[scope])
                .filter(Boolean);
              return (
                <article
                  key={app.id}
                  className="flex flex-col gap-4 border-b border-white/[0.06] py-5 first:pt-0 last:border-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-4">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/[0.1] bg-white/[0.05] text-lg font-bold">
                      {application.monogram}
                    </div>
                    <div className="min-w-0">
                      <h2 className="font-semibold">{application.name}</h2>
                      <p className="mt-0.5 text-xs text-[var(--color-pocu-muted)]">
                        {application.description}
                      </p>
                      <p className="mt-2 text-xs text-[var(--color-pocu-muted)]">
                        Подключено {new Date(app.connected_at).toLocaleDateString('ru-RU')}
                      </p>
                      {permissions.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {permissions.map((permission) => (
                            <span
                              key={permission}
                              className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11px] text-[var(--color-pocu-muted)]"
                            >
                              {permission}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                  <button
                    onClick={() => revoke(app.id)}
                    disabled={revokingId !== null}
                    className="shrink-0 self-start rounded-xl border border-red-500/25 px-4 py-2.5 text-xs font-medium text-red-300 transition hover:border-red-400/50 hover:bg-red-500/[0.06] disabled:cursor-not-allowed disabled:opacity-50 sm:self-center"
                  >
                    {revokingId === app.id ? 'Отзываем…' : 'Отозвать доступ'}
                  </button>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="py-10 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.03] text-xl">
              ◈
            </div>
            <h2 className="font-medium">Пока ничего не подключено</h2>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-[var(--color-pocu-muted)]">
              Когда вы разрешите какому-либо сервису использовать ваш Pocu ID, он появится здесь.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
