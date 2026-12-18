// src/features/dashboard/NotificationsClient.tsx
'use client';

import { useEffect, useState } from 'react';

type Item = {
  id: string;
  type: 'system' | 'security';
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
};

export function NotificationsClient() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await fetch('/api/notifications');
    const data = await res.json();
    setItems(data.items);
    setUnread(data.unread);
  }

  useEffect(() => {
    load();
  }, []);

  async function readAll() {
    setBusy(true);
    try {
      await fetch('/api/notifications/read-all', { method: 'POST' });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function markRead(id: string) {
    await fetch(`/api/notifications/${id}`, { method: 'POST' });
    await load();
  }

  if (!items) {
    return (
      <div className="space-y-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-24 rounded-2xl bg-white/[0.03] animate-pulse" />
        ))}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="glass-card !p-10 text-center">
        <p className="text-[14px] text-[var(--color-pocu-muted)]">
          Пока нет уведомлений. Здесь будут появляться события безопасности и системные сообщения.
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <span className="text-[12.5px] text-[var(--color-pocu-muted)]">
          {unread > 0 ? `${unread} непрочитанных` : 'Все прочитаны'}
        </span>
        {unread > 0 && (
          <button
            onClick={readAll}
            disabled={busy}
            className="pocu-text-action text-[12px] text-[var(--color-pocu-muted)] hover:text-white transition-colors disabled:opacity-60"
          >
            Прочитать все
          </button>
        )}
      </div>

      <div className="space-y-2">
        {items.map((n) => (
          <button
            key={n.id}
            onClick={() => !n.read && markRead(n.id)}
            className={`w-full text-left glass-card !p-5 transition-opacity ${
              n.read ? 'opacity-60' : ''
            }`}
          >
            <div className="flex items-start gap-3">
              <span
                className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${
                  n.read
                    ? 'bg-[var(--color-pocu-muted)]/30'
                    : n.type === 'security'
                    ? 'bg-amber-400'
                    : 'bg-[#886BF2]'
                }`}
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10.5px] tracking-[0.14em] uppercase font-medium text-[var(--color-pocu-muted)]">
                    {n.type === 'security' ? 'Безопасность' : 'Система'}
                  </span>
                  <span className="text-[10.5px] text-[var(--color-pocu-muted)]/60">
                    {new Date(n.createdAt).toLocaleString('ru-RU', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <div className="mt-1 text-[13.5px] font-medium">{n.title}</div>
                <div className="mt-1 text-[12.5px] text-[var(--color-pocu-muted)]">
                  {n.body}
                </div>
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}