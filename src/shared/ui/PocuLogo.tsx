// src/shared/ui/PocuLogo.tsx
'use client';

import { useState } from 'react';

export function PocuLogo({
  size = 44,
  withText = true,
  src = '/pocu-id/logo.png',
}: {
  size?: number;
  withText?: boolean;
  src?: string;
}) {
  const [failed, setFailed] = useState(false);

  return (
    <div className="flex items-center gap-3">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <div className="absolute inset-0 rounded-[30%] bg-gradient-to-br from-[#886BF2] to-[#5EADF2] blur-lg opacity-40" />
        {failed ? (
          <>
            <div className="absolute inset-0 rounded-[30%] bg-gradient-to-br from-[#886BF2] via-[#7a6bf0] to-[#5EADF2]" />
            <div className="absolute inset-0 flex items-center justify-center text-white font-bold" style={{ fontSize: size * 0.44 }}>
              P
            </div>
          </>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt="Pocu ID"
            width={size}
            height={size}
            className="relative rounded-[30%] object-contain"
            onError={() => setFailed(true)}
          />
        )}
      </div>
      {withText && (
        <div className="leading-tight">
          <div className="text-[15px] font-semibold tracking-tight">Pocu ID</div>
          <div className="text-[10.5px] text-[var(--color-pocu-muted)] font-medium tracking-[0.14em] uppercase">
            Единый аккаунт
          </div>
        </div>
      )}
    </div>
  );
}
