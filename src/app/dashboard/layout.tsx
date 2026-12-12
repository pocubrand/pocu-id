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
  { href: '/dashboard', label: 'Обзор', mobileLabel: 'Главная', icon: HomeIcon },
  { href: '/dashboard/profile', label: 'Профиль', mobileLabel: 'Профиль', icon: UserIcon },
  { href: '/dashboard/security', label: 'Безопасность', mobileLabel: 'Защита', icon: ShieldIcon },
  { href: '/dashboard/apps', label: 'Приложения', mobileLabel: 'Прилож.', icon: GridIcon },
  { href: '/dashboard/notifications', label: 'Уведомления', mobileLabel: 'Увед.', icon: BellIcon },
  { href: '/dashboard/settings', label: 'Настройки', mobileLabel: 'Настр.', icon: SettingsIcon },
];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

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
    const { error } = await getSupabaseBrowser().auth.signOut({ scope: 'local' });
    if (error) {
      console.error('Pocu ID sign-out failed:', error.message);
      setLoggingOut(false);
      return;
    }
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
          <PocuLogo size={38} />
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
          </div>
        </header>

        <div className="dashboard-content">{children}</div>

        {moreOpen && (
          <div className="dashboard-more-backdrop" onClick={() => setMoreOpen(false)}>
            <nav className="dashboard-more-menu" aria-label="?????????????? ???????" onClick={(event) => event.stopPropagation()}>
              {[nav[3], nav[4], nav[5]].map(({ href, label, icon: Icon }) => {
                const active = pathname.startsWith(href);
                return (
                  <Link key={href} href={href} onClick={() => setMoreOpen(false)} className={`dashboard-more-link ${active ? 'is-active' : ''}`}>
                    <Icon /><span>{label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>
        )}

        <nav className="dashboard-tabbar" aria-label="????????? ?????????">
          {[nav[0], nav[1], nav[2]].map(({ href, label, icon: Icon }) => {
            const active = href === '/dashboard' ? pathname === href : pathname.startsWith(href);
            return (
              <Link key={href} href={href} aria-label={label} aria-current={active ? 'page' : undefined} className={`dashboard-tab-link ${active ? 'is-active' : ''}`}>
                <span className="dashboard-tab-icon"><Icon /></span>
              </Link>
            );
          })}
          <button type="button" aria-label="???" aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)} className={`dashboard-tab-link ${moreOpen || ['/dashboard/apps', '/dashboard/notifications', '/dashboard/settings'].some((path) => pathname.startsWith(path)) ? 'is-active' : ''}`}>
            <span className="dashboard-tab-icon">{moreOpen ? <XIcon /> : <GridIcon />}</span>
          </button>
        </nav>
      </main>
    </div>
  );
}
