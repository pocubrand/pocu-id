'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { getSupabaseBrowser } from '@/lib/supabase-browser';
import { PocuLogo } from '@/shared/ui/PocuLogo';
import {
  HomeIcon, UserIcon, ShieldIcon, GridIcon, BellIcon, SettingsIcon, LogOutIcon, ChevronRightIcon,
} from '@/shared/ui/icons';

const nav = [
  { href: '/dashboard', label: 'Обзор', icon: HomeIcon },
  { href: '/dashboard/profile', label: 'Профиль', icon: UserIcon },
  { href: '/dashboard/security', label: 'Безопасность', icon: ShieldIcon },
  { href: '/dashboard/apps', label: 'Приложения', icon: GridIcon },
];
const desktopNav = [nav[0], nav[3], nav[2]];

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

const SIDEBAR_COLLAPSED_KEY = 'pocu-id-sidebar-collapsed';
function getSidebarCollapsedSnapshot() {
  try { return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true'; }
  catch { return false; }
}
function subscribeSidebarCollapsed(onChange: () => void) {
  window.addEventListener('storage', onChange);
  window.addEventListener('pocu-sidebar-state-change', onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener('pocu-sidebar-state-change', onChange);
  };
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = normalizePath(usePathname());
  const [loading, setLoading] = useState(true);
  const sidebarCollapsed = useSyncExternalStore(subscribeSidebarCollapsed, getSidebarCollapsedSnapshot, () => false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isAdmin, setIsAdmin] = useState(false);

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

    supabase.auth.getSession().then(async ({ data, error }) => {
      if (!active) return;
      if (error || !data.session) {
        router.replace('/login');
        return;
      }
      const { data: assurance, error: assuranceError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assuranceError) {
        console.error('Pocu ID MFA assurance check failed:', assuranceError.message);
        router.replace('/login');
        return;
      }
      if (assurance.nextLevel === 'aal2' && assurance.currentLevel !== 'aal2') {
        router.replace('/login?mfa=required');
        return;
      }
      if (!active) return;
      currentUserId = data.session.user.id;
      setIsAdmin(data.session.user.app_metadata?.pocu_role === 'admin');
      setLoading(false);
      void refreshUnreadCount(currentUserId);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      if (!session) {
        currentUserId = null;
        setUnreadCount(0);
        setIsAdmin(false);
        router.replace('/login');
      } else {
        currentUserId = session.user.id;
        setIsAdmin(session.user.app_metadata?.pocu_role === 'admin');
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

  function toggleSidebar() {
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(!sidebarCollapsed));
      window.dispatchEvent(new Event('pocu-sidebar-state-change'));
    } catch { /* local storage may be unavailable */ }
  }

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

  const activeTabIndex = pathname === '/dashboard/notifications' ? -1
    : nav.findIndex(({ href }) => routeIsActive(pathname, href));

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
    <div className={`dashboard-shell ${sidebarCollapsed ? 'is-sidebar-collapsed' : ''}`}>
      <aside className="dashboard-sidebar">
        <div className="dashboard-brand-row">
          <Link href="/dashboard" className="dashboard-brand" aria-label="Pocu ID — главная">
            <PocuLogo size={38} withText={!sidebarCollapsed} />
          </Link>
        </div>

        <nav className="dashboard-nav" aria-label="Основная навигация">
          {desktopNav.map(({ href, label, icon: Icon }) => {
            const active = routeIsActive(pathname, href);
            return (
              <Link key={href} href={href} aria-label={label} title={label} aria-current={active ? 'page' : undefined} className={`dashboard-nav-link ${active ? 'is-active' : ''}`}>
                <Icon />
                <span>{label}</span>
                {active && <span className="dashboard-nav-indicator" />}
              </Link>
            );
          })}
          {isAdmin && (
            <Link href="/admin/" aria-label="Администрирование" title="Администрирование" className={`dashboard-nav-link ${routeIsActive(pathname, '/admin') ? 'is-active' : ''}`}>
              <ShieldIcon />
              <span>Администрирование</span>
            </Link>
          )}
        </nav>

        <div className="dashboard-sidebar-bottom">
          <Link href="/dashboard/profile" aria-label="Профиль" title="Профиль" aria-current={routeIsActive(pathname, '/dashboard/profile') ? 'page' : undefined}
            className={`dashboard-nav-link dashboard-profile-nav-link ${routeIsActive(pathname, '/dashboard/profile') ? 'is-active' : ''}`}>
            <UserIcon />
            <span>Профиль</span>
            {routeIsActive(pathname, '/dashboard/profile') && <span className="dashboard-nav-indicator" />}
          </Link>
          <button
            type="button"
            className="dashboard-nav-link dashboard-sidebar-toggle"
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? 'Развернуть меню' : 'Свернуть меню'}
            aria-expanded={!sidebarCollapsed}
            title={sidebarCollapsed ? 'Развернуть меню' : 'Свернуть меню'}
          >
            <ChevronRightIcon className={!sidebarCollapsed ? 'is-expanded' : ''} />
            <span>{sidebarCollapsed ? 'Развернуть меню' : 'Свернуть меню'}</span>
          </button>
        </div>
      </aside>

      <main className="dashboard-main">
        <header className="dashboard-topbar">
          <Link href="/dashboard" className="dashboard-topbar-brand" aria-label="Pocu ID — главная">
            <PocuLogo size={34} />
          </Link>
          <div className="dashboard-topbar-actions">
            {isAdmin && <Link href="/admin/" className="dashboard-notifications-button" aria-label="Администрирование"><ShieldIcon size={20} /></Link>}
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
            <button onClick={logout} disabled={loggingOut} className="dashboard-logout-button"
              aria-label={loggingOut ? 'Выполняется выход' : 'Выйти из аккаунта'}
              title={loggingOut ? 'Выполняется выход' : 'Выйти из аккаунта'}>
              <LogOutIcon size={20} />
            </button>
          </div>
        </header>

        <div className="dashboard-content">{children}</div>

        <nav
          className="dashboard-tabbar"
          aria-label="Основная навигация"
          style={{ '--active-index': activeTabIndex } as React.CSSProperties}
        >
          <span className="dashboard-tab-bubble" aria-hidden="true" style={{ opacity: activeTabIndex < 0 ? 0 : 1 }} />
          {nav.map(({ href, label, icon: Icon }) => {
            const active = routeIsActive(pathname, href);
            return (
              <Link key={href} href={href} aria-label={label} aria-current={active ? 'page' : undefined} className={`dashboard-tab-link ${active ? 'is-active' : ''}`}>
                <span className="dashboard-tab-icon"><Icon size={24} /></span>
              </Link>
            );
          })}
        </nav>
      </main>
    </div>
  );
}
