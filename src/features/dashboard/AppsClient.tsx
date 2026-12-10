// src/features/dashboard/AppsClient.tsx
'use client';

import { useEffect, useState } from 'react';

type App = {
  slug: string;
  name: string;
  description: string;
  scopes: string[];
  color: string;
  status: 'available' | 'dev' | 'coming-soon';
  connected: boolean;
  connectedAt: string | null;
};

export function AppsClient() {
  const [apps, setApps] = useState<App[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function load() {
    const res = await fetch('/api/apps');
    const data = await res.json();
    setApps(data.apps);
  }

  useEffect(() => {
    load();
  }, []);

  async function toggle(app: App) {
    setBusy(app.slug);
    try {
      await fetch(`/api/apps/${app.slug}`, {
        method: app.connected ? 'DELETE' : 'POST',
      });
      await load();
    } finally {
      setBusy(null);
    }
  }

  if (!apps) {
    return (
      <div className="space-y-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-20 rounded-2xl bg-white/[0.03] animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {apps.map((app) => (
        <div key={app.slug} className="glass-card !p-5">
          <div className="flex items-start gap-4">
            <div
              className="w-11 h-11 rounded-xl flex items-center justify-center text-white text-[15px] font-semibold shrink-0"
              style={{ background: `linear-gradient(135deg, ${app.color}, ${app.color}99)` }}
            >
              {app.name.split(' ')[1]?.slice(0, 1) ?? 'P'}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-[14.5px] font-semibold">{app.name}</h3>
                {app.connected && (
                  <span className="text-[10px] tracking-[0.1em] uppercase px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300/90 ring-1 ring-emerald-500/20">
                    Подключено
                  </span>
                )}
                {app.status !== 'available' && !app.connected && (
                  <span className="text-[10px] tracking-[0.1em] uppercase px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300/80 ring-1 ring-amber-500/20">
                    В разработке
                  </span>
                )}
              </div>
              <p className="mt-1 text-[12.5px] text-[var(--color-pocu-muted)]">
                {app.description}
              </p>
              <div className="mt-2 text-[11px] text-[var(--color-pocu-muted)]/80">
                Разрешения: {app.scopes.join(', ')}
                {app.connectedAt && (
                  <> · подключено {new Date(app.connectedAt).toLocaleDateString('ru-RU')}</>
                )}
              </div>
            </div>
          {app.status === 'available' ? (
            <button
              onClick={() => toggle(app)}
              disabled={busy === app.slug}
              className={`shrink-0 text-[12.5px] px-3.5 py-2 rounded-lg font-medium transition-colors disabled:opacity-60 ${
                app.connected
                  ? 'text-red-300/90 border border-red-500/25 hover:bg-red-500/10'
                  : 'btn-primary !w-auto !h-auto !px-4 !py-2'
              }`}
            >
              {busy === app.slug ? '…' : app.connected ? 'Отозвать' : 'Подключить'}
            </button>
          ) : (
            <span className="shrink-0 text-[10.5px] tracking-[0.14em] uppercase font-medium text-[var(--color-pocu-muted)] px-2.5 py-1 rounded-md bg-white/[0.03] border border-white/[0.06]">
              В разработке
            </span>
          )}
          </div>
        </div>
      ))}

      <p className="text-[11.5px] text-[var(--color-pocu-muted)]/70 text-center pt-4">
        В демо-режиме подключение не требует OAuth-согласия — это заглушка под будущую интеграцию.
      </p>
    </div>
  );
}