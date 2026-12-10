// src/features/dashboard/SettingsClient.tsx
'use client';

import { useEffect, useState } from 'react';

type Settings = {
  theme: 'dark' | 'light' | 'system';
  language: 'ru' | 'en';
  emailNotifications: boolean;
  securityNotifications: boolean;
  profileVisibility: 'public' | 'private';
  deleteRequestedAt: string | null;
};

export function SettingsClient() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch('/api/settings')
      .then((r) => r.json())
      .then((d) => setSettings(d.settings));
  }, []);

  function applyTheme(mode: 'dark' | 'light' | 'system') {
    const root = document.documentElement;
    root.setAttribute('data-theme-mode', mode);
    if (mode === 'system') {
      const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      root.setAttribute('data-theme', dark ? 'dark' : 'light');
    } else {
      root.setAttribute('data-theme', mode);
    }
    // Сохраняем выбор в cookie на 1 год, чтобы layout мог применить тему до отрисовки
    document.cookie = `pocu_theme=${mode}; path=/; max-age=31536000; samesite=lax`;
  }

  async function patch(update: Partial<Settings>) {
    if (!settings) return;
    const next = { ...settings, ...update };
    setSettings(next);
    setSaved(false);
    await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(update),
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
    if (update.theme) applyTheme(update.theme);
  }

  async function requestDelete() {
    setBusy(true);
    try {
      await fetch('/api/settings/delete-request', { method: 'POST' });
      const r = await fetch('/api/settings').then((r) => r.json());
      setSettings(r.settings);
      setConfirmDelete(false);
    } finally {
      setBusy(false);
    }
  }

  if (!settings) {
    return <div className="h-64 rounded-2xl bg-white/[0.03] animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      {/* Оформление */}
      <Block title="Оформление" hint="Тема интерфейса Pocu ID">
        <div className="grid grid-cols-3 gap-2">
          {(['dark', 'light', 'system'] as const).map((t) => (
            <button
              key={t}
              onClick={() => patch({ theme: t })}
              className={`py-3 rounded-xl border text-[12.5px] font-medium transition-all ${
                settings.theme === t
                  ? 'border-[#886BF2]/60 bg-[#886BF2]/10 text-white'
                  : 'border-white/[0.06] bg-white/[0.02] text-[var(--color-pocu-muted)] hover:text-white'
              }`}
            >
              {t === 'dark' ? 'Тёмная' : t === 'light' ? 'Светлая' : 'Системная'}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[11.5px] text-[var(--color-pocu-muted)]/70">
          «Системная» следует за настройкой вашей ОС.
        </p>
      </Block>

      {/* Язык */}
      <Block title="Язык интерфейса">
        <div className="grid grid-cols-2 gap-2">
          <button className="py-3 rounded-xl border border-[#886BF2]/60 bg-[#886BF2]/10 text-[12.5px] font-medium text-[var(--color-pocu-text)]">
            Русский
          </button>
          <button disabled className="py-3 rounded-xl border border-white/[0.06] bg-white/[0.02] text-[12.5px] font-medium text-[var(--color-pocu-muted)] cursor-not-allowed">
            English · скоро
          </button>
        </div>
        <p className="mt-2 text-[11.5px] text-[var(--color-pocu-muted)]/70">
          Полноценная локализация появится позже. Выбор сохраняется в настройках.
        </p>
      </Block>

      {/* Уведомления */}
      <Block title="Уведомления">
        <Toggle
          label="Email-уведомления"
          hint="Email-канал в разработке — флаг сохраняется для будущей отправки"
          value={settings.emailNotifications}
          onChange={(v) => patch({ emailNotifications: v })}
        />
        <Toggle
          label="Уведомления безопасности"
          hint="Входы с новых устройств, смена пароля"
          value={settings.securityNotifications}
          onChange={(v) => patch({ securityNotifications: v })}
        />
      </Block>

      {/* Приватность */}
      <Block title="Конфиденциальность">
        <div className="grid grid-cols-2 gap-2">
          {(['public', 'private'] as const).map((v) => (
            <button
              key={v}
              onClick={() => patch({ profileVisibility: v })}
              className={`py-3 rounded-xl border text-[12.5px] font-medium transition-all ${
                settings.profileVisibility === v
                  ? 'border-[#886BF2]/60 bg-[#886BF2]/10 text-white'
                  : 'border-white/[0.06] bg-white/[0.02] text-[var(--color-pocu-muted)] hover:text-white'
              }`}
            >
              {v === 'public' ? 'Публичный профиль' : 'Приватный'}
            </button>
          ))}
        </div>
      </Block>

      {/* Опасная зона */}
      <div className="glass-card !p-6 border-red-500/20">
        <h2 className="text-[15px] font-semibold text-red-300">Удаление аккаунта</h2>
        <p className="mt-1 text-[13px] text-[var(--color-pocu-muted)]">
          Запрос на удаление будет обработан модерацией в течение 30 дней. До этого момента аккаунт сохраняется.
        </p>

        {settings.deleteRequestedAt ? (
          <div className="mt-4 rounded-xl border border-amber-500/25 bg-amber-500/[0.08] px-4 py-3 text-[12.5px] text-amber-300/90">
            Запрос создан{' '}
            {new Date(settings.deleteRequestedAt).toLocaleDateString('ru-RU')}.
            Аккаунт будет удалён по истечении срока.
          </div>
        ) : !confirmDelete ? (
          <button
            onClick={() => setConfirmDelete(true)}
            className="mt-4 px-4 py-2 rounded-xl border border-red-500/30 text-[12.5px] text-red-300/90 hover:bg-red-500/10 transition-colors"
          >
            Запросить удаление
          </button>
        ) : (
          <div className="mt-4 flex items-center gap-3">
            <button
              onClick={requestDelete}
              disabled={busy}
              className="px-4 py-2 rounded-xl bg-red-500/20 border border-red-500/40 text-[12.5px] text-red-200 hover:bg-red-500/30 transition-colors disabled:opacity-60"
            >
              {busy ? 'Отправляем…' : 'Да, запросить удаление'}
            </button>
            <button
              onClick={() => setConfirmDelete(false)}
              className="px-4 py-2 rounded-xl text-[12.5px] text-[var(--color-pocu-muted)] hover:text-white"
            >
              Отмена
            </button>
          </div>
        )}
      </div>

      {saved && (
        <div className="fixed bottom-6 right-6 z-50 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.1] backdrop-blur-xl px-4 py-3 text-[12.5px] text-emerald-300 shadow-lg">
          Сохранено
        </div>
      )}
    </div>
  );
}

function Block({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="glass-card !p-6">
      <h2 className="text-[15px] font-semibold mb-1">{title}</h2>
      {hint && (
        <p className="text-[12.5px] text-[var(--color-pocu-muted)] mb-4">{hint}</p>
      )}
      <div className={hint ? '' : 'mt-3'}>{children}</div>
    </div>
  );
}

function Toggle({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!value)}
      className="w-full flex items-center justify-between py-3 text-left group"
    >
      <div className="flex-1">
        <div className="text-[13.5px] font-medium">{label}</div>
        {hint && (
          <div className="text-[11.5px] text-[var(--color-pocu-muted)] mt-0.5">
            {hint}
          </div>
        )}
      </div>
      <span
        className={`relative w-10 h-6 rounded-full transition-colors shrink-0 ml-4 ${
          value ? 'bg-[#886BF2]' : 'bg-white/[0.1]'
        }`}
      >
        <span
          className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
            value ? 'translate-x-[18px]' : 'translate-x-0.5'
          }`}
        />
      </span>
    </button>
  );
}