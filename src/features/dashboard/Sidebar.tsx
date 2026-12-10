// src/features/dashboard/Sidebar.tsx
'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { PocuLogo } from '@/shared/ui/PocuLogo';
import {
  HomeIcon,
  UserIcon,
  ShieldIcon,
  GridIcon,
  BellIcon,
  SettingsIcon,
  LogOutIcon,
  MenuIcon,
  XIcon,
} from '@/shared/ui/icons';

type User = {
  id: string;
  email: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
};

const NAV = [
  { href: '/dashboard', label: 'Главная', icon: HomeIcon },
  { href: '/dashboard/profile', label: 'Мой профиль', icon: UserIcon },
  { href: '/dashboard/security', label: 'Безопасность', icon: ShieldIcon },
  { href: '/dashboard/apps', label: 'Приложения', icon: GridIcon },
  { href: '/dashboard/notifications', label: 'Уведомления', icon: BellIcon },
  { href: '/dashboard/settings', label: 'Настройки', icon: SettingsIcon },
];

export function Sidebar({ user }: { user: User }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  async function logout() {
    setLoggingOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      // Жёсткая навигация: полностью очищает клиентское состояние (включая возможный кеш /login)
      window.location.href = '/login';
    } catch {
      setLoggingOut(false);
    }
  }

  const initials = (user.displayName || user.username || user.email)
    .slice(0, 1)
    .toUpperCase();

  return (
    <>
      {/* Mobile top bar */}
      <div className="lg:hidden fixed top-0 inset-x-0 z-40 h-16 border-b border-white/[0.06] bg-[#04080f]/85 backdrop-blur-xl">
        <div className="h-full px-4 flex items-center justify-between">
          <PocuLogo size={32} />
          <button
            onClick={() => setOpen(true)}
            className="p-2 -mr-2 rounded-lg text-[var(--color-pocu-muted)] hover:text-white transition-colors"
            aria-label="Открыть меню"
          >
            <MenuIcon />
          </button>
        </div>
      </div>

      {/* Overlay */}
      {open && (
        <div
          onClick={() => setOpen(false)}
          className="lg:hidden fixed inset-0 z-50 bg-black/60 backdrop-blur-sm animate-[fadeIn_.2s_ease]"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed top-0 left-0 z-50 h-dvh w-[264px] flex flex-col
          border-r border-white/[0.06] bg-[#04080f]/85 backdrop-blur-2xl
          transition-transform duration-300 ease-out
          ${open ? 'translate-x-0' : '-translate-x-full'} lg:translate-x-0`}
      >
        {/* Logo */}
        <div className="h-16 px-5 flex items-center justify-between border-b border-white/[0.06]">
          <PocuLogo size={34} />
          <button
            onClick={() => setOpen(false)}
            className="lg:hidden p-2 -mr-2 rounded-lg text-[var(--color-pocu-muted)] hover:text-white"
            aria-label="Закрыть"
          >
            <XIcon />
          </button>
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-1">
          {NAV.map((item) => {
            const active =
              item.href === '/dashboard'
                ? pathname === '/dashboard'
                : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className={`group relative flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-medium transition-all duration-200
                  ${
                    active
                      ? 'text-white bg-gradient-to-r from-[#886BF2]/20 to-[#5EADF2]/10 shadow-[inset_0_0_0_1px_rgba(136,107,242,0.25)]'
                      : 'text-[var(--color-pocu-muted)] hover:text-white hover:bg-white/[0.04]'
                  }`}
              >
                {active && (
                  <span className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-[2px] rounded-full bg-gradient-to-b from-[#886BF2] to-[#5EADF2]" />
                )}
                <Icon
                  className={active ? 'text-[#a78bfa]' : 'text-current'}
                />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* User footer */}
        <div className="border-t border-white/[0.06] p-3">
          <Link
            href="/dashboard/profile"
            onClick={() => setOpen(false)}
            className="flex items-center gap-3 px-2 py-2 rounded-xl hover:bg-white/[0.04] transition-colors"
          >
            {user.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={user.avatarUrl}
                alt={user.displayName ?? user.username}
                className="w-9 h-9 rounded-xl object-cover ring-1 ring-white/10"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#886BF2] to-[#5EADF2] flex items-center justify-center text-white text-[14px] font-semibold ring-1 ring-white/10">
                {initials}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium truncate">
                {user.displayName || user.username}
              </div>
              <div className="text-[11px] text-[var(--color-pocu-muted)] truncate">
                @{user.username}
              </div>
            </div>
          </Link>

          <button
            onClick={logout}
            disabled={loggingOut}
            className="mt-2 w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-medium text-[var(--color-pocu-muted)] hover:text-white hover:bg-white/[0.04] transition-colors disabled:opacity-60"
          >
            <LogOutIcon />
            <span>{loggingOut ? 'Выходим…' : 'Выйти'}</span>
          </button>
        </div>
      </aside>
    </>
  );
}