'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { getSupabaseBrowser } from '@/lib/supabase-browser';

type ProfileFields = {
  username: string;
  display_name: string;
  avatar_url: string;
};

export default function ProfilePage() {
  const router = useRouter();
  const [id, setId] = useState('');
  const [email, setEmail] = useState('');
  const [fields, setFields] = useState<ProfileFields>({
    username: '',
    display_name: '',
    avatar_url: '',
  });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseBrowser();

    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!active) return;
      if (!user) {
        router.replace('/login');
        return;
      }

      setId(user.id);
      setEmail(user.email ?? '');

      const { data, error } = await supabase
        .from('pocu_id_profiles')
        .select('username,display_name,avatar_url')
        .eq('id', user.id)
        .maybeSingle();

      if (!active) return;
      if (data) {
        setFields({
          username: data.username ?? '',
          display_name: data.display_name ?? '',
          avatar_url: data.avatar_url ?? '',
        });
      } else if (error) {
        setMessage('Не удалось загрузить данные профиля. Попробуйте обновить страницу.');
      }
    });

    return () => { active = false; };
  }, [router]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage('');

    const username = fields.username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,30}$/.test(username)) {
      setMessage('Имя пользователя: 3–30 символов, латиница, цифры и подчёркивание.');
      setBusy(false);
      return;
    }

    const { error } = await getSupabaseBrowser()
      .from('pocu_id_profiles')
      .update({
        username,
        display_name: fields.display_name.trim() || null,
        avatar_url: fields.avatar_url || null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);

    setMessage(
      error?.code === '23505'
        ? 'Это имя пользователя уже занято.'
        : error?.message ?? 'Изменения профиля сохранены.',
    );
    setBusy(false);
  }

  async function upload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !id) return;

    if (file.size > 2 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setMessage('Выберите PNG, JPG или WebP размером до 2 МБ.');
      event.target.value = '';
      return;
    }

    setBusy(true);
    setMessage('');
    const supabase = getSupabaseBrowser();
    const path = id + '/' + crypto.randomUUID();
    const { error } = await supabase.storage
      .from('pocu-id-avatars')
      .upload(path, file, { contentType: file.type, upsert: true });

    if (error) {
      setMessage('Не удалось загрузить аватар. ' + error.message);
    } else {
      const { data } = supabase.storage.from('pocu-id-avatars').getPublicUrl(path);
      setFields(current => ({ ...current, avatar_url: data.publicUrl }));
      setMessage('Аватар загружен. Сохраните профиль, чтобы применить изменения.');
    }
    setBusy(false);
    event.target.value = '';
  }

  const initials = (fields.display_name || fields.username || email || 'P').slice(0, 1).toUpperCase();

  return (
    <div className="dashboard-page dashboard-profile-page fade-up">
      <header className="dashboard-page-heading">
        <div>
          <span className="dashboard-page-eyebrow">ЛИЧНЫЙ КАБИНЕТ</span>
          <h1>Мой профиль</h1>
          <p>Управляйте публичной информацией и данными своего аккаунта Pocu ID.</p>
        </div>
      </header>

      <form onSubmit={save} className="dashboard-profile-form">
        <section className="glass-card dashboard-profile-identity">
          <div className="dashboard-profile-avatar">
            {fields.avatar_url ? (
              <Image
                src={fields.avatar_url}
                alt="Аватар профиля"
                width={112}
                height={112}
                unoptimized
                className="h-full w-full rounded-[1.65rem] object-cover"
              />
            ) : (
              <span>{initials}</span>
            )}
          </div>
          <div className="dashboard-profile-identity-copy">
            <span className="dashboard-page-eyebrow">ВАШ АККАУНТ</span>
            <h2>{fields.display_name || fields.username || 'Профиль Pocu ID'}</h2>
            <p>{email || 'Email не указан'}</p>
          </div>
          <label className="dashboard-profile-upload">
            {busy ? 'Подождите…' : 'Изменить аватар'}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={upload}
              disabled={busy}
            />
          </label>
          <p className="dashboard-profile-hint">PNG, JPG или WebP · до 2 МБ</p>
        </section>

        <section className="glass-card dashboard-profile-fields">
          <div className="dashboard-profile-section-heading">
            <div>
              <h2>Информация профиля</h2>
              <p>Эти данные могут отображаться в подключённых приложениях.</p>
            </div>
          </div>

          <div className="dashboard-profile-fields-grid">
            <Field
              label="Email"
              value={email}
              disabled
              hint="Адрес электронной почты вашего аккаунта"
            />
            <Field
              label="Имя пользователя"
              value={fields.username}
              onChange={value => setFields(current => ({ ...current, username: value }))}
              hint="3–30 символов: латиница, цифры и подчёркивание"
            />
            <Field
              label="Отображаемое имя"
              value={fields.display_name}
              onChange={value => setFields(current => ({ ...current, display_name: value }))}
              hint="Имя, которое будут видеть другие пользователи"
            />
          </div>

          <div className="dashboard-profile-id">
            <span>Уникальный ID аккаунта</span>
            <code>{id || 'Загрузка…'}</code>
          </div>

          {message && (
            <p role="status" aria-live="polite" className="dashboard-profile-message">
              {message}
            </p>
          )}

          <div className="dashboard-profile-actions">
            <button type="submit" className="btn-primary dashboard-profile-save" disabled={busy || !id}>
              {busy ? 'Сохраняем…' : 'Сохранить изменения'}
            </button>
          </div>
        </section>
      </form>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  disabled,
  hint,
}: {
  label: string;
  value: string;
  onChange?: (value: string) => void;
  disabled?: boolean;
  hint: string;
}) {
  return (
    <label className="dashboard-profile-field">
      <span>{label}</span>
      <input
        className="glass-input"
        value={value}
        disabled={disabled}
        onChange={event => onChange?.(event.target.value)}
      />
      <small>{hint}</small>
    </label>
  );
}
