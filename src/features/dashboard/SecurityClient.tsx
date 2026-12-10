// src/features/dashboard/SecurityClient.tsx
'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldIcon, LockIcon, LogOutIcon } from '@/shared/ui/icons';
import { useEffect } from 'react';
import { TwoFactorModal } from './TwoFactorModal';

type Session = {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  isCurrent: boolean;
};

type HistoryItem = {
  id: string;
  success: boolean;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
};

function parseUA(ua: string | null): string {
  if (!ua) return 'Неизвестное устройство';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Mac OS/i.test(ua)) return 'macOS';
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad|iOS/i.test(ua)) return 'iOS';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'Устройство';
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString('ru-RU', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

export function SecurityClient({
  initialSessions,
  history,
  currentSessionId,
}: {
  initialSessions: Session[];
  history: HistoryItem[];
  currentSessionId: string;
}) {
  const router = useRouter();
  const [sessions, setSessions] = useState(initialSessions);
  const [busy, setBusy] = useState<string | null>(null);

  // Password form
  const [pwForm, setPwForm] = useState({ current: '', next: '' });
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwOk, setPwOk] = useState(false);
  const [pwFieldErrors, setPwFieldErrors] = useState<Record<string, string[]>>({});

  async function revokeSession(id: string) {
    setBusy(id);
    try {
      const res = await fetch(`/api/security/sessions/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setSessions((s) => s.filter((x) => x.id !== id));
      }
    } finally {
      setBusy(null);
    }
  }

  async function revokeAll() {
    setBusy('all');
    try {
      const res = await fetch('/api/security/sessions/revoke-all', { method: 'POST' });
      if (res.ok) {
        setSessions((s) => s.filter((x) => x.id === currentSessionId));
      }
    } finally {
      setBusy(null);
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError(null);
    setPwOk(false);
    setPwFieldErrors({});
    setPwSaving(true);
    try {
      const res = await fetch('/api/security/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: pwForm.current,
          newPassword: pwForm.next,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.details) setPwFieldErrors(data.details);
        setPwError(data.error ?? 'Не удалось обновить пароль');
        return;
      }
      setPwOk(true);
      setPwForm({ current: '', next: '' });
      // все остальные сессии отозваны — обновим список
      setSessions((s) => s.filter((x) => x.id === currentSessionId));
      router.refresh();
    } catch {
      setPwError('Не удалось связаться с сервером');
    } finally {
      setPwSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* 2FA */}
      <TwoFactorBlock />

      {/* Смена пароля */}
      <div className="glass-card !p-6">
        <div className="flex items-start gap-4 mb-5">
          <div className="w-10 h-10 rounded-xl bg-[#5EADF2]/10 ring-1 ring-[#5EADF2]/20 flex items-center justify-center text-[#7cc3f5]">
            <LockIcon size={18} />
          </div>
          <div>
            <h2 className="text-[15px] font-semibold">Смена пароля</h2>
            <p className="mt-1 text-[13px] text-[var(--color-pocu-muted)]">
              После смены все остальные сессии будут завершены.
            </p>
          </div>
        </div>

        <form onSubmit={changePassword} className="space-y-3">
          <div>
            <label className="block text-[10.5px] uppercase tracking-[0.14em] text-[var(--color-pocu-muted)] font-medium mb-2">
              Текущий пароль
            </label>
            <input
              type="password"
              className="glass-input"
              value={pwForm.current}
              onChange={(e) => setPwForm((f) => ({ ...f, current: e.target.value }))}
              autoComplete="current-password"
            />
          </div>
          <div>
            <label className="block text-[10.5px] uppercase tracking-[0.14em] text-[var(--color-pocu-muted)] font-medium mb-2">
              Новый пароль
            </label>
            <input
              type="password"
              className="glass-input"
              value={pwForm.next}
              onChange={(e) => setPwForm((f) => ({ ...f, next: e.target.value }))}
              autoComplete="new-password"
            />
            {pwFieldErrors.newPassword?.map((m) => (
              <p key={m} className="mt-1 text-[11.5px] text-red-400/90">{m}</p>
            ))}
          </div>

          {pwError && (
            <div className="rounded-xl border border-red-500/25 bg-red-500/[0.08] px-4 py-3 text-[13px] text-red-300/90">
              {pwError}
            </div>
          )}
          {pwOk && (
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.08] px-4 py-3 text-[13px] text-emerald-300/90">
              Пароль обновлён. Остальные сессии завершены.
            </div>
          )}

          <button type="submit" disabled={pwSaving} className="btn-primary !w-auto px-6">
            {pwSaving ? 'Сохраняем…' : 'Обновить пароль'}
          </button>
        </form>
      </div>

      {/* Активные сессии */}
      <div className="glass-card !p-6">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 className="text-[15px] font-semibold">Активные сессии</h2>
            <p className="mt-1 text-[13px] text-[var(--color-pocu-muted)]">
              Устройства, с которых выполнен вход.
            </p>
          </div>
          {sessions.filter((s) => !s.isCurrent).length > 0 && (
            <button
              onClick={revokeAll}
              disabled={busy === 'all'}
              className="text-[12px] px-3 py-1.5 rounded-lg border border-red-500/25 text-red-300/90 hover:bg-red-500/10 transition-colors disabled:opacity-60"
            >
              {busy === 'all' ? 'Завершаем…' : 'Завершить все'}
            </button>
          )}
        </div>

        <div className="space-y-2">
          {sessions.map((s) => (
            <div
              key={s.id}
              className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3"
            >
              <div className="w-9 h-9 rounded-lg bg-white/[0.04] flex items-center justify-center text-[var(--color-pocu-muted)]">
                <LogOutIcon size={16} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[13.5px] font-medium">
                    {parseUA(s.userAgent)}
                  </span>
                  {s.isCurrent && (
                    <span className="text-[10px] tracking-[0.1em] uppercase px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300/90 ring-1 ring-emerald-500/20">
                      Это устройство
                    </span>
                  )}
                </div>
                <div className="text-[11.5px] text-[var(--color-pocu-muted)] truncate">
                  {s.ipAddress ?? '—'} · {fmtDate(s.createdAt)}
                </div>
              </div>
              {!s.isCurrent && (
                <button
                  onClick={() => revokeSession(s.id)}
                  disabled={busy === s.id}
                  className="text-[12px] px-3 py-1.5 rounded-lg text-[var(--color-pocu-muted)] hover:text-white hover:bg-white/[0.04] transition-colors disabled:opacity-60"
                >
                  {busy === s.id ? '…' : 'Завершить'}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* История входов */}
      <div className="glass-card !p-6">
        <h2 className="text-[15px] font-semibold mb-1">История входов</h2>
        <p className="text-[13px] text-[var(--color-pocu-muted)] mb-5">
          Последние 15 попыток входа в аккаунт.
        </p>

        {history.length === 0 ? (
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-8 text-center text-[13px] text-[var(--color-pocu-muted)]">
            Пока нет записей.
          </div>
        ) : (
          <div className="space-y-1.5">
            {history.map((h) => (
              <div
                key={h.id}
                className="flex items-center gap-3 px-4 py-2.5 rounded-lg hover:bg-white/[0.02] transition-colors"
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    h.success ? 'bg-emerald-400' : 'bg-red-400'
                  }`}
                />
                <div className="flex-1 min-w-0 text-[12.5px]">
                  <span className={h.success ? 'text-white/90' : 'text-red-300/90'}>
                    {h.success ? 'Успешный вход' : 'Неудачная попытка'}
                  </span>
                  <span className="text-[var(--color-pocu-muted)]">
                    {' '}· {parseUA(h.userAgent)} · {h.ipAddress ?? '—'}
                  </span>
                </div>
                <span className="text-[11px] text-[var(--color-pocu-muted)] shrink-0">
                  {fmtDate(h.createdAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function TwoFactorBlock() {
  const [status, setStatus] = useState<{
    enabled: boolean;
    backupCodesRemaining: number;
  } | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  async function load() {
    const res = await fetch('/api/security/2fa/status');
    if (res.ok) setStatus(await res.json());
  }

  useEffect(() => {
    load();
  }, []);

  if (!status) {
    return <div className="h-24 rounded-2xl bg-white/[0.03] animate-pulse" />;
  }

  return (
    <div className="glass-card !p-6">
      <div className="flex items-start gap-4">
        <div className="w-10 h-10 rounded-xl bg-[#886BF2]/10 ring-1 ring-[#886BF2]/20 flex items-center justify-center text-[#a78bfa]">
          <ShieldIcon size={18} />
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-[15px] font-semibold">Двухфакторная аутентификация</h2>
            {status.enabled ? (
              <span className="text-[10px] tracking-[0.1em] uppercase px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300/90 ring-1 ring-emerald-500/20">
                Включена
              </span>
            ) : (
              <span className="text-[10px] tracking-[0.1em] uppercase px-1.5 py-0.5 rounded bg-white/[0.04] text-[var(--color-pocu-muted)] ring-1 ring-white/[0.06]">
                Выключена
              </span>
            )}
          </div>
          <p className="mt-1 text-[13px] text-[var(--color-pocu-muted)]">
            {status.enabled
              ? `Резервных кодов осталось: ${status.backupCodesRemaining}`
              : 'Дополнительная защита с помощью TOTP-приложения.'}
          </p>
          <button
            onClick={() => setModalOpen(true)}
            className={`mt-3 px-4 py-2 rounded-xl text-[12.5px] font-medium transition-colors ${
              status.enabled
                ? 'border border-red-500/30 text-red-300/90 hover:bg-red-500/10'
                : 'btn-primary !w-auto !h-auto !px-4 !py-2'
            }`}
          >
            {status.enabled ? 'Отключить' : 'Включить 2FA'}
          </button>
        </div>
      </div>

      {modalOpen && (
        <TwoFactorModal
          enabled={status.enabled}
          onClose={() => setModalOpen(false)}
          onChanged={load}
        />
      )}
    </div>
  );
}