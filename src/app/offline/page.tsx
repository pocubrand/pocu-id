// src/app/offline/page.tsx
import { PocuLogo } from '@/shared/ui/PocuLogo';
import { RetryButton } from './RetryButton';

export const metadata = { title: 'Нет соединения — Pocu ID' };

export default function OfflinePage() {
  return (
    <div className="min-h-dvh flex items-center justify-center px-4">
      <div className="glass-card !p-8 max-w-sm text-center">
        <div className="flex justify-center mb-6">
          <PocuLogo size={44} />
        </div>
        <h1 className="text-[22px] font-semibold tracking-tight mb-2">
          Нет соединения
        </h1>
        <p className="text-[13.5px] text-[var(--color-pocu-muted)] leading-relaxed">
          Проверьте интернет и попробуйте снова. Pocu ID вернётся, как только сеть
          появится.
        </p>
        <RetryButton className="btn-primary mt-6" />
      </div>
    </div>
  );
}