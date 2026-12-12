'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { getSupabaseBrowser } from '@/lib/supabase-browser';

type ConnectedAppSummary = { id: string; app_slug: string; connected_at: string };
type NotificationSummary = { id: string; title: string; body: string; created_at: string };

type Profile = {
  id: string;
  username: string;
  display_name: string | null;
  email: string | null;
  email_verified: boolean;
  created_at: string;
  avatar_url: string | null;
};

export default function DashboardPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [apps, setApps] = useState<ConnectedAppSummary[]>([]);
  const [notifications, setNotifications] = useState<NotificationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseBrowser();
    supabase.auth.getUser().then(async ({ data: { user }, error: authError }) => {
      if (!active) return;
      if (authError || !user) { router.replace('/login'); return; }
      const [profileResult, appsResult, notificationsResult] = await Promise.all([
        supabase.from('pocu_id_profiles').select('id,username,display_name,email,email_verified,created_at,avatar_url').eq('id', user.id).maybeSingle(),
        supabase.from('pocu_id_connected_apps').select('id,app_slug,connected_at').eq('user_id', user.id).is('revoked_at', null),
        supabase.from('pocu_id_notifications').select('id,title,body,created_at').eq('user_id', user.id).is('read_at', null).order('created_at', { ascending: false }).limit(5),
      ]);
      if (!active) return;
      if (profileResult.error) setError(profileResult.error.message);
      setProfile(profileResult.data as Profile | null);
      setApps(appsResult.data ?? []);
      setNotifications(notificationsResult.data ?? []);
      setLoading(false);
    }).catch(() => {
      if (active) { setError('Не удалось загрузить данные аккаунта.'); setLoading(false); }
    });
    return () => { active = false; };
  }, [router]);

  if (loading) {
    return (
      <div className="dashboard-overview-loading">
        <div className="dashboard-skeleton dashboard-skeleton-hero" />
        <div className="dashboard-skeleton-grid">
          {[1, 2, 3].map(item => <div key={item} className="dashboard-skeleton dashboard-skeleton-stat" />)}
        </div>
        <div className="dashboard-skeleton dashboard-skeleton-panel" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="glass-card dashboard-error-card">
        <span className="dashboard-eyebrow">POCU ID</span>
        <h1 className="mt-3 text-2xl font-semibold">Не удалось открыть кабинет</h1>
        <p className="mt-2 text-sm text-[var(--color-pocu-muted)]">{error || 'Профиль не найден. Попробуйте войти снова.'}</p>
        <Link className="mt-5 inline-flex text-sm text-[#a78bfa]" href="/login">Перейти ко входу <span aria-hidden="true">→</span></Link>
      </div>
    );
  }

  const name = profile.display_name || profile.username || 'Пользователь';
  const initials = name.slice(0, 1).toUpperCase();

  return (
    <div className="fade-up dashboard-overview">
      <section className="dashboard-hero">
        <div className="dashboard-hero-copy">
          <span className="dashboard-eyebrow">ЛИЧНЫЙ КАБИНЕТ · POCU ID</span>
          <h1 className="mt-3 text-3xl sm:text-[2.35rem] font-semibold">{name}</h1>
          <p className="mt-3 max-w-xl text-sm leading-7 text-[var(--color-pocu-muted)]">
            Ваш единый аккаунт для продуктов экосистемы Pocu. Здесь можно управлять профилем, безопасностью и подключёнными приложениями.
          </p>
          <div className="dashboard-hero-actions">
            <Link href="/dashboard/profile" className="dashboard-primary-link">Настроить профиль <span aria-hidden="true">↗</span></Link>
            <Link href="/dashboard/security" className="dashboard-secondary-link">Безопасность</Link>
          </div>
        </div>
        <div className="dashboard-hero-visual" aria-hidden="true">
          <div className="dashboard-hero-orbit dashboard-hero-orbit-one" />
          <div className="dashboard-hero-orbit dashboard-hero-orbit-two" />
          <div className="dashboard-hero-avatar">
            {profile.avatar_url ? <Image src={profile.avatar_url} alt="" width={80} height={80} unoptimized /> : <span>{initials}</span>}
          </div>
          <div className="dashboard-hero-spark dashboard-hero-spark-one" />
          <div className="dashboard-hero-spark dashboard-hero-spark-two" />
          <span className="dashboard-hero-mark">POCU</span>
        </div>
      </section>

      {error && <p className="mb-5 text-sm text-amber-300">{error}</p>}

      <div className="dashboard-section-heading">
        <div><span className="dashboard-eyebrow">СОСТОЯНИЕ АККАУНТА</span><h2>Всё под контролем</h2></div>
        <span className="dashboard-live-status"><i /> Аккаунт активен</span>
      </div>

      <div className="dashboard-stat-grid">
        <Stat label="Email" value={profile.email_verified ? 'Подтверждён' : 'Не подтверждён'} detail={profile.email ?? 'Адрес не указан'} icon="@" tone={profile.email_verified ? 'success' : 'warning'} />
        <Stat label="Приложения" value={String(apps.length)} detail="Подключено к Pocu ID" icon="◇" />
        <Stat label="Уведомления" value={String(notifications.length)} detail="Ожидают вашего внимания" icon="✳" />
      </div>

      <div className="dashboard-panel-grid">
        <section className="glass-card dashboard-info-panel">
          <div className="dashboard-panel-heading">
            <div><span className="dashboard-eyebrow">ВАШИ ДАННЫЕ</span><h2>Информация об аккаунте</h2></div>
            <Link href="/dashboard/profile" className="dashboard-text-link">Изменить <span aria-hidden="true">→</span></Link>
          </div>
          <div className="dashboard-info-grid">
            <Info label="Email" value={profile.email ?? '—'} />
            <Info label="Имя пользователя" value={'@' + profile.username} />
            <Info label="Уникальный ID" value={profile.id} mono />
            <Info label="Дата создания" value={new Date(profile.created_at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })} />
          </div>
        </section>

        <section className="glass-card dashboard-notifications-panel">
          <div className="dashboard-panel-heading">
            <div><span className="dashboard-eyebrow">ЦЕНТР СОБЫТИЙ</span><h2>Уведомления</h2></div>
            <Link href="/dashboard/notifications" className="dashboard-text-link">Все <span aria-hidden="true">→</span></Link>
          </div>
          {notifications.length ? (
            <div className="dashboard-notification-list">
              {notifications.map(notification => (
                <article key={notification.id} className="dashboard-notification">
                  <span className="dashboard-notification-dot" />
                  <div><h3>{notification.title}</h3><p>{notification.body}</p><time>{new Date(notification.created_at).toLocaleDateString('ru-RU')}</time></div>
                </article>
              ))}
            </div>
          ) : (
            <div className="dashboard-empty-state"><span>✧</span><p>Пока всё спокойно</p><small>Новые уведомления появятся здесь.</small></div>
          )}
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value, detail, icon, tone }: { label: string; value: string; detail: string; icon: string; tone?: 'success' | 'warning' }) {
  return (
    <div className="glass-card dashboard-stat-card">
      <div className="dashboard-stat-top"><span className={`dashboard-stat-icon ${tone ?? ''}`}>{icon}</span><span className="dashboard-stat-label">{label}</span></div>
      <div className="dashboard-stat-value">{value}</div>
      <div className="dashboard-stat-detail">{detail}</div>
    </div>
  );
}

function Info({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return <div className="dashboard-info-item"><div>{label}</div><span className={mono ? 'is-mono' : ''}>{value}</span></div>;
}
