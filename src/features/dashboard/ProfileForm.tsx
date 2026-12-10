// src/features/dashboard/ProfileForm.tsx
'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

type User = {
  id: string;
  email: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  createdAt: string;
};

export function ProfileForm({ user }: { user: User }) {
  const router = useRouter();
  const [form, setForm] = useState({
    displayName: user.displayName ?? '',
    username: user.username,
    avatarUrl: user.avatarUrl ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const update = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setSaved(false);
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setSaving(true);
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: form.displayName || null,
          username: form.username,
          avatarUrl: form.avatarUrl || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.details) setFieldErrors(data.details);
        setError(data.error ?? 'Не удалось сохранить');
        return;
      }
      setSaved(true);
      router.refresh();
    } catch {
      setError('Не удалось связаться с сервером');
    } finally {
      setSaving(false);
    }
  }

  const initials = (user.displayName || user.username).slice(0, 1).toUpperCase();

  const [uploading, setUploading] = useState(false);

  async function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch('/api/upload/avatar', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? 'Не удалось загрузить аватар');
        return;
      }

      setForm((f) => ({ ...f, avatarUrl: data.avatarUrl }));
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch {
      setError('Не удалось связаться с сервером');
    } finally {
      setUploading(false);
    }
  }

  return (
    <form onSubmit={save} className="glass-card !p-6 space-y-6">
      <div className="flex items-center gap-5">
        {form.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={form.avatarUrl}
            alt="Аватар"
            className="w-16 h-16 rounded-2xl object-cover ring-1 ring-white/10"
          />
        ) : (
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#886BF2] to-[#5EADF2] flex items-center justify-center text-white text-xl font-semibold">
            {initials}
          </div>
        )}
        <div className="flex-1">
          <label className="block text-[10.5px] uppercase tracking-[0.14em] text-[var(--color-pocu-muted)] font-medium mb-2">
            Аватар
          </label>
          <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-white/[0.08] bg-white/[0.02] text-[12.5px] font-medium cursor-pointer hover:bg-white/[0.04] transition-colors">
            {uploading ? 'Загрузка…' : 'Загрузить изображение'}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleAvatarUpload}
              disabled={uploading}
            />
          </label>
          <p className="mt-1.5 text-[11px] text-[var(--color-pocu-muted)]/70">
            PNG, JPG или WebP, до 2 МБ
          </p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-[10.5px] uppercase tracking-[0.14em] text-[var(--color-pocu-muted)] font-medium mb-2">
            Отображаемое имя
          </label>
          <input
            className="glass-input"
            value={form.displayName}
            onChange={update('displayName')}
            placeholder="Как к вам обращаться"
          />
          {fieldErrors.displayName?.map((m) => (
            <p key={m} className="mt-1 text-[11.5px] text-red-400/90">{m}</p>
          ))}
        </div>

        <div>
          <label className="block text-[10.5px] uppercase tracking-[0.14em] text-[var(--color-pocu-muted)] font-medium mb-2">
            Имя пользователя
          </label>
          <input
            className="glass-input"
            value={form.username}
            onChange={update('username')}
            placeholder="pocu_user"
          />
          {fieldErrors.username?.map((m) => (
            <p key={m} className="mt-1 text-[11.5px] text-red-400/90">{m}</p>
          ))}
        </div>
      </div>

      {/* Только для чтения */}
      <div className="grid gap-4 sm:grid-cols-2 pt-2 border-t border-white/[0.06]">
        <ReadOnly label="Email" value={user.email} />
        <ReadOnly label="Уникальный ID" value={user.id} mono />
        <ReadOnly
          label="Дата регистрации"
          value={new Date(user.createdAt).toLocaleDateString('ru-RU', {
            day: 'numeric', month: 'long', year: 'numeric',
          })}
        />
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/25 bg-red-500/[0.08] px-4 py-3 text-[13px] text-red-300/90">
          {error}
        </div>
      )}

      <div className="flex items-center gap-3">
        <button type="submit" disabled={saving} className="btn-primary !w-auto px-6">
          {saving ? 'Сохраняем…' : 'Сохранить'}
        </button>
        {saved && <span className="text-[12.5px] text-emerald-400">Сохранено</span>}
      </div>
    </form>
  );
}

function ReadOnly({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-[10.5px] uppercase tracking-[0.14em] text-[var(--color-pocu-muted)] font-medium mb-1">
        {label}
      </div>
      <div className={`text-[13.5px] ${mono ? 'font-mono text-[12px] text-[var(--color-pocu-muted)]' : ''}`}>
        {value}
      </div>
    </div>
  );
}