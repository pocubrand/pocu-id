'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { getSupabaseBrowser } from '@/lib/supabase-browser';

const nav = [
  ['/dashboard', 'Обзор'],
  ['/dashboard/profile', 'Профиль'],
  ['/dashboard/security', 'Безопасность'],
  ['/dashboard/apps', 'Приложения'],
  ['/dashboard/notifications', 'Уведомления'],
  ['/dashboard/settings', 'Настройки'],
];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const supabase = getSupabaseBrowser();
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!alive) return;
      if (!data.session) router.replace('/login');
      else { setEmail(data.session.user.email ?? ''); setLoading(false); }
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) router.replace('/login');
      else { setEmail(session.user.email ?? ''); setLoading(false); }
    });
    return () => { alive = false; listener.subscription.unsubscribe(); };
  }, [router]);

  async function logout() {
    await getSupabaseBrowser().auth.signOut();
    router.replace('/login');
  }

  if (loading) return <div className="min-h-dvh flex items-center justify-center text-sm text-[var(--color-pocu-muted)]">Проверяем сессию…</div>;

  return (
    <div className="min-h-dvh">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] border-r border-white/[0.06] bg-[#04080f]/85 p-6 backdrop-blur-xl lg:flex lg:flex-col">
        <Link href="/dashboard" className="mb-10 flex items-center gap-3 text-xl font-semibold tracking-tight"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#886BF2] to-[#5EADF2]">P</span>Pocu ID</Link>
        <nav className="space-y-1">
          {nav.map(([href,label]) => <Link key={href} href={href} className={`block rounded-xl px-4 py-3 text-[13px] transition-colors ${pathname === href ? 'bg-[#886BF2]/15 text-white' : 'text-[var(--color-pocu-muted)] hover:bg-white/[0.04] hover:text-white'}`}>{label}</Link>)}
        </nav>
        <div className="mt-auto border-t border-white/[0.06] pt-5">
          <div className="mb-3 truncate text-xs text-[var(--color-pocu-muted)]">{email}</div>
          <button onClick={logout} className="w-full rounded-xl border border-white/[0.08] px-4 py-2.5 text-left text-xs text-[var(--color-pocu-muted)] hover:bg-white/[0.04]">Выйти</button>
        </div>
      </aside>
      <main className="lg:pl-[264px]">
        <div className="mx-auto max-w-6xl px-5 pb-16 pt-8 sm:px-8 lg:px-10 lg:pt-10">
          <div className="mb-7 flex flex-wrap items-center justify-between gap-3 lg:hidden">
            <Link href="/dashboard" className="font-semibold">Pocu ID</Link>
            <button onClick={logout} className="text-xs text-[var(--color-pocu-muted)]">Выйти</button>
          </div>
          <nav className="mb-8 flex gap-2 overflow-x-auto pb-2 lg:hidden">
            {nav.map(([href,label]) => <Link key={href} href={href} className={`shrink-0 rounded-full border px-3 py-2 text-xs ${pathname === href ? 'border-[#886BF2]/50 bg-[#886BF2]/15 text-white' : 'border-white/[0.08] text-[var(--color-pocu-muted)]'}`}>{label}</Link>)}
          </nav>
          {children}
        </div>
      </main>
    </div>
  );
}
