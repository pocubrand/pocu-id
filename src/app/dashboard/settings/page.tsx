'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getSupabaseBrowser } from '@/lib/supabase-browser';

type Settings = {
  theme: 'dark' | 'light' | 'system';
  language: 'ru' | 'en';
  email_notifications: boolean;
  security_notifications: boolean;
  profile_visibility: 'public' | 'private';
  delete_requested_at: string | null;
};
const defaults: Settings = {
  theme: 'dark', language: 'ru', email_notifications: true,
  security_notifications: true, profile_visibility: 'public', delete_requested_at: null,
};

export default function SettingsPage() {
  const router = useRouter();
  const client = getSupabaseBrowser();
  const [userId, setUserId] = useState('');
  const [settings, setSettings] = useState<Settings>(defaults);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    let active = true;
    client.auth.getUser().then(async ({ data: { user } }) => {
      if (!active) return;
      if (!user) { router.replace('/login'); return; }
      setUserId(user.id);
      const { data, error } = await client.from('pocu_id_user_settings')
        .select('*').eq('user_id', user.id).maybeSingle();
      if (!active) return;
      if (data) {
        const next = { ...defaults, ...data };
        setSettings(next);
        applyTheme(next.theme);
      } else if (error) setMessage('Не удалось загрузить настройки.');
    });
    return () => { active = false; };
  }, [client, router]);

  function applyTheme(mode: Settings['theme']) {
    try { localStorage.setItem('pocu-id-theme', mode); } catch { /* storage may be unavailable */ }
    document.documentElement.dataset.themeMode = mode;
    document.documentElement.dataset.theme = mode === 'system'
      ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : mode;
  }

  async function patch<K extends keyof Settings>(key: K, value: Settings[K]) {
    if (!userId || saving) return;
    setSaving(true); setMessage('');
    const { error } = await client.from('pocu_id_user_settings')
      .upsert({ user_id: userId, [key]: value }, { onConflict: 'user_id' });
    setSaving(false);
    if (error) { setMessage('Не удалось сохранить настройку. Попробуйте ещё раз.'); return; }
    setSettings(current => ({ ...current, [key]: value }));
    if (key === 'theme') applyTheme(value as Settings['theme']);
    setMessage('Настройка сохранена.');
  }

  async function deletionAction(action: 'request_deletion' | 'cancel_deletion') {
    if (busy) return;
    setBusy(true); setMessage('');
    const { data, error } = await client.functions.invoke('pocu-id-admin', { body: { action } });
    let payload: ({ error?: string; message?: string } & Record<string, unknown>) | null = data as ({ error?: string; message?: string } & Record<string, unknown>) | null;
    if (error) {
      const context = (error as { context?: unknown }).context;
      if (context instanceof Response) {
        try { payload = await context.clone().json(); } catch { /* use generic error below */ }
      }
    }
    setBusy(false);
    if (error || payload?.error) {
      const code = payload?.error;
      const text = code === 'reauthentication_required'
        ? payload?.message || 'Необходимо повторно подтвердить вход.'
        : code === 'unauthorized' ? 'Сессия истекла. Войдите в аккаунт заново.'
        : 'Не удалось обработать запрос. Попробуйте войти заново и повторить действие.';
      setMessage(text);
      return;
    }
    const { data: refreshed, error: refreshError } = await client.from('pocu_id_user_settings')
      .select('delete_requested_at').eq('user_id', userId).maybeSingle();
    if (refreshError) {
      setMessage('Действие выполнено, но не удалось обновить его отображение. Обновите страницу.');
    } else {
      setSettings(current => ({ ...current, delete_requested_at: refreshed?.delete_requested_at ?? null }));
      setConfirmDelete(false);
      setMessage(action === 'request_deletion'
        ? 'Запрос на удаление зарегистрирован. Вы можете отменить его, пока он находится на начальном этапе.'
        : 'Запрос на удаление отменён.');
    }
  }

  return <div className="fade-up settings-page">
    <h1 className="settings-title text-3xl font-semibold">Настройки</h1>
    <p className="settings-description mb-8 mt-2 text-sm text-[var(--color-pocu-muted)]">Оформление, уведомления и приватность.</p>
    <div className="settings-grid">
      <Block title="Оформление">
        <Choices value={settings.theme} options={[['dark', 'Тёмная'], ['light', 'Светлая'], ['system', 'Системная']]} onChange={value => patch('theme', value as Settings['theme'])} disabled={saving} />
      </Block>
      <Block title="Язык интерфейса">
        <Choices value={settings.language} options={[['ru', 'Русский']]} onChange={value => patch('language', value as Settings['language'])} disabled={saving} />
        <p className="mt-3 text-xs text-[var(--color-pocu-muted)]">Пока доступен только русский язык.</p>
      </Block>
      <Block title="Уведомления">
        <Toggle label="Email-уведомления" value={settings.email_notifications} onChange={value => patch('email_notifications', value)} disabled={saving} />
        <Toggle label="Уведомления безопасности" value={settings.security_notifications} onChange={value => patch('security_notifications', value)} disabled={saving} />
      </Block>
      <Block title="Конфиденциальность">
        <Choices value={settings.profile_visibility} options={[['public', 'Публичный профиль'], ['private', 'Приватный']]} onChange={value => patch('profile_visibility', value as Settings['profile_visibility'])} disabled={saving} />
      </Block>
      <Block title="Удаление аккаунта">
        <p className="text-sm text-[var(--color-pocu-muted)]">Перед отправкой запроса потребуется недавнее подтверждение входа. Если включена двухфакторная защита, понадобится свежий код из приложения-аутентификатора. Сам запрос не удаляет аккаунт автоматически.</p>
        {settings.delete_requested_at ? <>
          <p className="mt-3 text-sm text-amber-300">Запрос зарегистрирован {new Date(settings.delete_requested_at).toLocaleDateString('ru-RU')}.</p>
          <p className="mt-2 text-xs text-[var(--color-pocu-muted)]">Пока запрос не передан в обработку, его можно отменить.</p>
          <button type="button" disabled={busy} onClick={() => void deletionAction('cancel_deletion')} className="mt-4 rounded-xl border border-white/10 px-4 py-2 text-sm text-[var(--color-pocu-text)] disabled:opacity-50">{busy ? 'Обрабатываем…' : 'Отменить запрос'}</button>
        </> : confirmDelete ? <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" disabled={busy} onClick={() => void deletionAction('request_deletion')} className="rounded-xl border border-red-500/30 px-4 py-2 text-sm text-red-300 disabled:opacity-50">{busy ? 'Отправляем…' : 'Подтвердить запрос'}</button>
          <button type="button" onClick={() => setConfirmDelete(false)} className="text-sm text-[var(--color-pocu-muted)]">Отмена</button>
        </div> : <button type="button" onClick={() => setConfirmDelete(true)} className="mt-4 rounded-xl border border-red-500/30 px-4 py-2 text-sm text-red-300">Запросить удаление</button>}
      </Block>
      {message && <p role="status" aria-live="polite" className="text-sm text-[var(--color-pocu-muted)]">{message}</p>}
    </div>
  </div>;
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="glass-card settings-card !p-6"><h2 className="mb-4 font-semibold">{title}</h2>{children}</section>;
}
function Choices({ value, options, onChange, disabled = false }: { value: string; options: string[][]; onChange: (value: string) => void; disabled?: boolean }) {
  return <div className="flex flex-wrap gap-2">{options.map(([option, label]) => <button type="button" key={option} disabled={disabled} onClick={() => onChange(option)} className={`settings-choice rounded-xl border px-4 py-3 text-xs ${value === option ? 'border-[#886BF2]/60 bg-[#886BF2]/15' : 'border-white/[0.08]'}`}>{label}</button>)}</div>;
}
function Toggle({ label, value, onChange, disabled = false }: { label: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <button type="button" disabled={disabled} onClick={() => onChange(!value)} className="settings-toggle flex w-full items-center justify-between border-b border-white/[0.06] py-3 text-left text-sm last:border-0">{label}<span className={`rounded-full px-3 py-1 text-xs ${value ? 'bg-[#886BF2]/20 text-white' : 'bg-white/[0.06] text-[var(--color-pocu-muted)]'}`}>{value ? 'Вкл' : 'Выкл'}</span></button>;
}
