// src/features/pwa/InstallPrompt.tsx
'use client';

import { useEffect, useState } from 'react';
import { XIcon } from '@/shared/ui/icons';

type PromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const STORAGE_KEY = 'pocu_install_dismissed';

export function InstallPrompt() {
  const [event, setEvent] = useState<PromptEvent | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // На iOS Safari beforeinstallprompt не срабатывает — показываем свой баннер
    const isIOS =
      /iPad|iPhone|iPod/.test(navigator.userAgent) &&
      !('MSStream' in window);
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      ('standalone' in window.navigator && (window.navigator as Navigator & { standalone?: boolean }).standalone === true);

    if (isStandalone) return;
    if (localStorage.getItem(STORAGE_KEY) === '1') return;

    if (isIOS) {
      // На iOS показываем подсказку через 3 секунды
      const t = setTimeout(() => setVisible(true), 3000);
      return () => clearTimeout(t);
    }

    const handler = (e: Event) => {
      e.preventDefault();
      setEvent(e as PromptEvent);
      setVisible(true);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  async function install() {
    if (!event) return;
    await event.prompt();
    const choice = await event.userChoice;
    if (choice.outcome === 'accepted') {
      setVisible(false);
    }
    setEvent(null);
  }

  function dismiss() {
    localStorage.setItem(STORAGE_KEY, '1');
    setVisible(false);
  }

  if (!visible) return null;

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);

  return (
    <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:bottom-6 sm:max-w-sm z-[90] fade-up">
      <div className="glass-card !p-4 flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#886BF2] to-[#5EADF2] flex items-center justify-center text-white font-bold shrink-0">
          P
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[13.5px] font-semibold">Установить Pocu ID</div>
          <p className="mt-0.5 text-[11.5px] text-[var(--color-pocu-muted)]">
            {isIOS
              ? 'Нажмите «Поделиться» → «На экран "Домой"»'
              : 'Быстрый доступ с рабочего стола или экрана телефона'}
          </p>
          {!isIOS && (
            <button
              onClick={install}
              className="mt-2 text-[12px] font-medium text-[#a78bfa] hover:text-[#c4b5fd] transition-colors"
            >
              Установить →
            </button>
          )}
        </div>
        <button
          onClick={dismiss}
          className="p-1.5 -mr-1 -mt-1 text-[var(--color-pocu-muted)] hover:text-white rounded-lg shrink-0"
          aria-label="Закрыть"
        >
          <XIcon size={16} />
        </button>
      </div>
    </div>
  );
}