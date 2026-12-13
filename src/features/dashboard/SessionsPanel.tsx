'use client';

import { useCallback, useEffect, useState } from 'react';
import { getSupabaseBrowser } from '@/lib/supabase-browser';

type SessionItem = {
  id: string;
  session_label: string | null;
  user_agent: string | null;
  ip_address: string | null;
  last_seen_at: string;
  created_at: string;
  is_current: boolean;
  location: string | null;
};
type HistoryItem = {
  id: string;
  success: boolean;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
};

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Дата не определена';
  return date.toLocaleString('ru-RU', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function describeDevice(userAgent: string | null) {
  if (!userAgent) return 'Неизвестное устройство';
  const os = /iPhone|iPad|iPod/i.test(userAgent) ? 'iOS'
    : /Android/i.test(userAgent) ? 'Android'
    : /Windows/i.test(userAgent) ? 'Windows'
    : /Mac OS|Macintosh/i.test(userAgent) ? 'macOS'
    : /Linux/i.test(userAgent) ? 'Linux'
    : 'Устройство';
  const browser = /EdgA?\//i.test(userAgent) || /EdgiOS/i.test(userAgent) ? 'Edge'
    : /FxiOS/i.test(userAgent) || /Firefox\//i.test(userAgent) ? 'Firefox'
    : /OPR\//i.test(userAgent) || /OPiOS/i.test(userAgent) ? 'Opera'
    : /CriOS/i.test(userAgent) || (/Chrome\//i.test(userAgent) && !/Edg/i.test(userAgent)) ? 'Chrome'
    : /Safari\//i.test(userAgent) ? 'Safari'
    : 'Браузер';
  return `${os} · ${browser}`;
}

export function SessionsPanel() {
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    const supabase = getSupabaseBrowser();
    const { data, error: invokeError } = await supabase.functions.invoke('pocu-id-security', {
      body: { action: 'list' },
    });
    if (invokeError) {
      setError('Не удалось загрузить список сеансов. Попробуйте обновить страницу.');
      setLoading(false);
      return;
    }
    setSessions(data?.sessions ?? []);
    setHistory(data?.history ?? []);
    setLoading(false);
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronizes the panel with the remote session API.
  useEffect(() => { void load(); }, [load]);

  async function revokeSession(session: SessionItem) {
    if (session.is_current || revokingId) return;
    const confirmed = window.confirm(
      'Отключить ' + (session.session_label || 'это устройство') +
      '? Обновление авторизации может занять время до истечения уже выданного токена.'
    );
    if (!confirmed) return;

    setRevokingId(session.id);
    setError('');
    const { error: revokeError } = await getSupabaseBrowser().functions.invoke('pocu-id-security', {
      body: { action: 'revoke', session_id: session.id },
    });
    if (revokeError) {
      setError('Не удалось отключить устройство. ' + revokeError.message);
      setRevokingId(null);
      return;
    }
    await load();
    setRevokingId(null);
  }

  async function revokeOthers() {
    if (!window.confirm('Завершить все остальные сеансы? Текущий сеанс останется активным.')) return;
    setBusy(true);
    setError('');
    const { error: signOutError } = await getSupabaseBrowser().auth.signOut({ scope: 'others' });
    if (signOutError) {
      setError('Не удалось завершить остальные сеансы. ' + signOutError.message);
      setBusy(false);
      return;
    }
    await load();
    setBusy(false);
  }

  return (
    <section className="glass-card mb-5 !p-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="font-semibold">Активные устройства и сеансы</h2>
          <p className="mt-2 text-sm text-[var(--color-pocu-muted)]">
            Список синхронизируется с Supabase Auth. Геолокация по IP пока не подключена. Отзыв сеанса закрывает обновление авторизации; ранее выданный токен доступа может действовать до истечения срока.
          </p>
        </div>
        {sessions.some((session) => !session.is_current) && (
          <button
            onClick={revokeOthers}
            disabled={busy}
            className="rounded-xl border border-red-500/30 px-4 py-2 text-xs text-red-300 disabled:opacity-50"
          >
            {busy ? 'Завершаем…' : 'Завершить остальные'}
          </button>
        )}
      </div>

      {error && <p role="alert" className="mt-4 text-sm text-red-300">{error}</p>}

      {loading ? (
        <div className="mt-5 h-20 animate-pulse rounded-xl bg-white/[0.03]" />
      ) : sessions.length === 0 ? (
        <p className="mt-5 rounded-xl border border-white/[0.06] px-4 py-6 text-center text-sm text-[var(--color-pocu-muted)]">
          Активные сеансы не найдены.
        </p>
      ) : (
        <div className="mt-5 space-y-2">
          {sessions.map((session) => (
            <div key={session.id} className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium">{session.session_label || 'Неизвестное устройство'}</span>
                {session.is_current && (
                  <span className="rounded-md bg-emerald-500/10 px-2 py-1 text-[10px] uppercase tracking-wider text-emerald-300">
                    Это устройство
                  </span>
                )}
              </div>
              <div className="mt-2 grid gap-1 text-xs text-[var(--color-pocu-muted)] sm:grid-cols-2">
                <span>IP: {session.ip_address || 'Не определён'}</span>
                <span>Местоположение: {session.location || 'Не определено'}</span>
                <span>Вход: {formatDate(session.created_at)}</span>
                <span>Последнее обновление сеанса: {formatDate(session.last_seen_at)}</span>
              </div>
              {!session.is_current && (
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => void revokeSession(session)}
                    disabled={revokingId !== null || busy}
                    className="rounded-lg border border-red-500/25 bg-red-500/[0.06] px-3 py-1.5 text-xs font-medium text-red-300 transition hover:bg-red-500/[0.12] disabled:cursor-wait disabled:opacity-50"
                  >
                    {revokingId === session.id ? 'Отключаем…' : 'Отключить устройство'}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="mt-7 border-t border-white/[0.06] pt-5">
        <h3 className="font-medium">История входов</h3>
        <p className="mt-1 text-xs text-[var(--color-pocu-muted)]">Последние 15 подтверждённых сеансов.</p>
        {history.length === 0 ? (
          <p className="mt-4 text-sm text-[var(--color-pocu-muted)]">Записей пока нет. Новые входы будут появляться здесь.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {history.map((item) => (
              <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg px-2 py-2 text-xs">
                <div className="min-w-0">
                  <p className="font-medium text-[var(--color-pocu-text)]">
                    <span className={item.success ? 'text-emerald-400' : 'text-red-400'}>●</span>
                    {' '}{item.success ? 'Успешный вход' : 'Неудачная попытка'}
                  </p>
                  <p className="mt-1 text-[var(--color-pocu-muted)]">
                    {describeDevice(item.user_agent)} · {item.ip_address || 'IP не определён'}
                  </p>
                </div>
                <span className="shrink-0 text-[var(--color-pocu-muted)]">{formatDate(item.created_at)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
