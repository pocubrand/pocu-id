'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { getSupabaseBrowser } from '@/lib/supabase-browser';
import { PocuLogo } from '@/shared/ui/PocuLogo';
import {
  HomeIcon, UserIcon, ShieldIcon, GridIcon, BellIcon, SettingsIcon,
  LogOutIcon, MenuIcon, XIcon,
} from '@/shared/ui/icons';

const nav = [
  { href: '/dashboard', label: 'Обзор', icon: HomeIcon },
  { href: '/dashboard/profile', label: 'Профиль', icon: UserIcon },
  { href: '/dashboard/security', label: 'Безопасность', icon: ShieldIcon },
  { href: '/dashboard/apps', label: 'Приложения', icon: GridIcon },
  { href: '/dashboard/notifications', label: 'Уведомления', icon: BellIcon },
  { href: '/dashboard/settings', label: 'Настройки', icon: SettingsIcon },
];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(true);
  const [menu, setMenu] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    const supabase = getSupabaseBrowser();
    let active = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error || !data.session) {
        router.replace('/login');
        return;
      }
      setEmail(data.session.user.email ?? '');
      setLoading(false);
    });
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      if (!session) router.replace('/login');
      else {
        setEmail(session.user.email ?? '');
        setLoading(false);
      }
    });
    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, [router]);

  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    await getSupabaseBrowser().auth.signOut();
    router.replace('/login');
  }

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
          <PocuLogo size={38} withText={false} />
          <span className="dashboard-brand-copy"><strong>POCU ID</strong><small>Единый аккаунт</small></span>
        </Link>

        <div className="dashboard-nav-caption">ЛИЧНЫЙ КАБИНЕТ</div>
        <nav className="dashboard-nav" aria-label="Основная навигация">
          {nav.map(({ href, label, icon: Icon }) => {
            const active = href === '/dashboard' ? pathname === href : pathname.startsWith(href);
            return (
              <Link key={href} href={href} className={`dashboard-nav-link ${active ? 'is-active' : ''}`}>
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
        <header className="dashboard-mobile-header">
          <Link href="/dashboard" aria-label="Pocu ID — главная"><PocuLogo size={34} /></Link>
          <div className="dashboard-mobile-actions">
            <button onClick={logout} disabled={loggingOut} className="dashboard-mobile-logout">
              {loggingOut ? 'Выход…' : 'Выйти'}
            </button>
            <button
              onClick={() => setMenu(value => !value)}
              className="dashboard-menu-button"
              aria-label={menu ? 'Закрыть меню' : 'Открыть меню'}
              aria-expanded={menu}
            >
              {menu ? <XIcon /> : <MenuIcon />}
            </button>
          </div>
        </header>

        <nav className={`dashboard-mobile-nav ${menu ? 'is-open' : ''}`} aria-label="Мобильная навигация">
          {nav.map(({ href, label, icon: Icon }) => {
            const active = href === '/dashboard' ? pathname === href : pathname.startsWith(href);
            return (
              <Link key={href} href={href} onClick={() => setMenu(false)} className={`dashboard-nav-link ${active ? 'is-active' : ''}`}>
                <Icon /><span>{label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="dashboard-content">{children}</div>
      </main>
    </div>
  );
}
