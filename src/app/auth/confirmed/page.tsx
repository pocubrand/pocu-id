'use client';

import { useEffect, useState } from 'react';
import { PocuLogo } from '@/shared/ui/PocuLogo';
import { getSupabaseBrowser } from '@/lib/supabase-browser';
import { recordPocuIdLogin } from '@/lib/pocu-id-security';

type Status = 'checking' | 'success' | 'error';

export default function EmailConfirmedPage() {
  const [status, setStatus] = useState<Status>('checking');
  const [message, setMessage] = useState('Проверяем подтверждение почты…');

  useEffect(() => {
    let active = true;

    const finish = async () => {
      const supabase = getSupabaseBrowser();
      const url = new URL(window.location.href);
      const next = url.searchParams.get('next');
      let error: Error | null = null;

      if (url.searchParams.has('code')) {
        const result = await supabase.auth.exchangeCodeForSession(url.searchParams.get('code')!);
        error = result.error;
      } else {
        const result = await supabase.auth.getSession();
        error = result.error;
      }

      if (!active) return;

      if (error) {
        setStatus('error');
        setMessage('Не удалось подтвердить почту. Возможно, ссылка уже использована или срок её действия истёк. Запросите письмо ещё раз.');
        return;
      }

      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        setStatus('error');
        setMessage('Почта подтверждена, но активная сессия не создана. Перейдите ко входу и авторизуйтесь.');
        return;
      }

      window.history.replaceState({}, document.title, window.location.pathname);
      await recordPocuIdLogin();
      if (!active) return;

      if (next) {
        try {
          const target = new URL(next, window.location.origin);
          if (target.origin === window.location.origin && target.pathname.startsWith('/pocu-id/oauth/consent/')) {
            window.location.assign(target.toString());
            return;
          }
        } catch {
          // Ignore invalid or external return URLs and show the normal success state.
        }
      }

      setStatus('success');
      setMessage('Почта подтверждена. Теперь можно пользоваться Pocu ID.');
    };

    void finish();
    return () => { active = false; };
  }, []);

  return (
    <main className="min-h-dvh flex items-center justify-center px-4 py-12">
      <section className="glass-card w-full max-w-md text-center">
        <div className="mb-7 flex justify-center"><PocuLogo size={54} withText={false} /></div>
        <p className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-pocu-muted)]">Pocu ID</p>
        <h1 className="mb-3 text-2xl font-semibold">
          {status === 'success' ? 'Почта подтверждена' : status === 'error' ? 'Не удалось подтвердить почту' : 'Подтверждаем почту'}
        </h1>
        <p role="status" aria-live="polite" className="text-sm leading-relaxed text-[var(--color-pocu-muted)]">{message}</p>
        {status !== 'checking' && (
          <a href="/pocu-id/login/" className="btn-primary mt-7 inline-flex items-center justify-center">Перейти ко входу</a>
        )}
      </section>
    </main>
  );
}
