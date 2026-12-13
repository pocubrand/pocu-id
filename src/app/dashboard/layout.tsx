'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { getSupabaseBrowser } from '@/lib/supabase-browser';
import { PocuLogo } from '@/shared/ui/PocuLogo';
import {
  HomeIcon, UserIcon, ShieldIcon, GridIcon, BellIcon, SettingsIcon, LogOutIcon, XIcon,
} from '@/shared/ui/icons';

const nav = [
  { href: '/dashboard', label: 'Обзор', icon: HomeIcon },
  { href: '/dashboard/profile', label: 'Профиль', icon: UserIcon },
  { href: '/dashboard/security', label: 'Безопасность', icon: ShieldIcon },
  { href: '/dashboard/apps', label: 'Приложения', icon: GridIcon },
];

function normalizePath(path: string | null) {
  if (!path) return '/';
  let normalized = path;
  while (normalized.endsWith('/')) normalized = normalized.slice(0, -1);
  return normalized || '/';
}

function routeIsActive(pathname: string, href: string) {
  if (href === '/dashboard') return pathname === '/dashboard';
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = normalizePath(usePathname());
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    const supabase = getSupabaseBrowser();
    let active = true;
    let currentUserId: string | null = null;

    const refreshUnreadCount = async (userId: string) => {
      const { count, error } = await supabase
        .from('pocu_id_notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .is('read_at', null);
      if (active && !error) setUnreadCount(count ?? 0);
    };

    const handleNotificationsUpdated = () => {
      if (currentUserId) void refreshUnreadCount(currentUserId);
    };
    window.addEventListener('pocu-notifications-updated', handleNotificationsUpdated);

    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error || !data.session) {
        router.replace('/login');
        return;
      }
      currentUserId = data.session.user.id;
      setEmail(data.session.user.email ?? '');
      setLoading(false);
      void refreshUnreadCount(currentUserId);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      if (!session) {
        currentUserId = null;
        setUnreadCount(0);
        router.replace('/login');
      } else {
        currentUserId = session.user.id;
        setEmail(session.user.email ?? '');
        setLoading(false);
        void refreshUnreadCount(currentUserId);
      }
    });

    return () => {
      active = false;
      window.removeEventListener('pocu-notifications-updated', handleNotificationsUpdated);
      subscription.subscription.unsubscribe();
    };
  }, [router, pathname]);

  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    const { error } = await getSupabaseBrowser().auth.signOut({ scope: 'local' });
    if (error) {
      console.error('Pocu ID sign-out failed:', error.message);
      setLoggingOut(false);
      return;
    }
    router.replace('/login');
  }

  const moreActive = routeIsActive(pathname, '/dashboard/apps');
  const activeTabIndex = pathname === '/dashboard/notifications' ? -1
    : moreOpen || moreActive ? 3
      : routeIsActive(pathname, '/dashboard/security') ? 2
        : routeIsActive(pathname, '/dashboard/profile') ? 1 : 0;

  if (loading) {
    return (
      <div className="dashboard-loading">
        <PocuLogo size={36} />
        <span>Проверяем защищённую сессию…</span>
        <div className="dashboard-loading-line" />
      </div>
    );
  }

  return (
    <div className="dashboard-shell">
      <aside className="dashboard-sidebar">
        <Link href="/dashboard" className="dashboard-brand" aria-label="Pocu ID — главная">
          <PocuLogo size={38} />
        </Link>

        <div className="dashboard-nav-caption">ЛИЧНЫЙ КАБИНЕТ</div>
        <nav className="dashboard-nav" aria-label="Основная навигация">
          {nav.map(({ href, label, icon: Icon }) => {
            const active = routeIsActive(pathname, href);
            return (
              <Link key={href} href={href} aria-current={active ? 'page' : undefined} className={`dashboard-nav-link ${active ? 'is-active' : ''}`}>
                <Icon />
                <span>{label}</span>
                {active && <span className="dashboard-nav-indicator" />}
              </Link>
            );
          })}
        </nav>

        <div className="dashboard-sidebar-bottom">
          <div className="dashboard-account">
            <div className="dashboard-account-avatar">{email.slice(0, 1).toUpperCase() || 'P'}</div>
            <div className="dashboard-account-copy">
              <strong>Ваш аккаунт</strong>
              <span title={email}>{email}</span>
            </div>
          </div>
          <button onClick={logout} disabled={loggingOut} className="dashboard-logout">
            <LogOutIcon />
            <span>{loggingOut ? 'Выходим…' : 'Выйти из аккаунта'}</span>
          </button>
        </div>
      </aside>

      <main className="dashboard-main">
        <header className="dashboard-topbar">
          <Link href="/dashboard" className="dashboard-topbar-brand" aria-label="Pocu ID — главная">
            <PocuLogo size={34} />
          </Link>
          <div className="dashboard-topbar-actions">
            <Link
              href="/dashboard/notifications"
              className={`dashboard-notifications-button ${pathname === '/dashboard/notifications' ? 'is-active' : ''}`}
              aria-label={unreadCount > 0 ? `Уведомления, непрочитанных: ${unreadCount}` : 'Уведомления'}
              aria-current={pathname === '/dashboard/notifications' ? 'page' : undefined}
            >
              <BellIcon size={20} />
              {unreadCount > 0 && <span className="dashboard-notification-badge">{unreadCount > 9 ? '9+' : unreadCount}</span>}
            </Link>
            <Link
              href="/dashboard/settings"
              className={`dashboard-notifications-button ${routeIsActive(pathname, '/dashboard/settings') ? 'is-active' : ''}`}
              aria-label="Настройки"
              aria-current={routeIsActive(pathname, '/dashboard/settings') ? 'page' : undefined}
            >
              <SettingsIcon size={20} />
            </Link>
            <button onClick={logout} disabled={loggingOut} className="dashboard-mobile-logout">
              {loggingOut ? 'Выход…' : 'Выйти'}
            </button>
          </div>
        </header>

        <div className="dashboard-content">{children}</div>

        {moreOpen && (
          <div className="dashboard-more-backdrop" onClick={() => setMoreOpen(false)}>
            <nav className="dashboard-more-menu" aria-label="Дополнительные разделы" onClick={(event) => event.stopPropagation()}>
              {[nav[3]].map(({ href, label, icon: Icon }) => {
                const active = routeIsActive(pathname, href);
                return (
                  <Link key={href} href={href} onClick={() => setMoreOpen(false)} className={`dashboard-more-link ${active ? 'is-active' : ''}`}>
                    <Icon /><span>{label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>
        )}

        <nav
          className="dashboard-tabbar"
          aria-label="Основная навигация"
          style={{ '--active-index': activeTabIndex } as React.CSSProperties}
        >
          <span className="dashboard-tab-bubble" aria-hidden="true" style={{ opacity: activeTabIndex < 0 ? 0 : 1 }} />
          {[nav[0], nav[1], nav[2]].map(({ href, label, icon: Icon }) => {
            const active = routeIsActive(pathname, href);
            return (
              <Link key={href} href={href} aria-label={label} aria-current={active ? 'page' : undefined} className={`dashboard-tab-link ${active ? 'is-active' : ''}`}>
                <span className="dashboard-tab-icon"><Icon size={24} /></span>
              </Link>
            );
          })}
          <button type="button" aria-label="Дополнительные разделы" aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)} className={`dashboard-tab-link ${moreActive || moreOpen ? 'is-active' : ''}`}>
            <span className="dashboard-tab-icon">{moreOpen ? <XIcon size={24} /> : <GridIcon size={24} />}</span>
          </button>
        </nav>
      </main>
    </div>
  );
}
