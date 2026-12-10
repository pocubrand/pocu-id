// src/features/oauth/ConsentForm.tsx
'use client';

import { PocuLogo } from '@/shared/ui/PocuLogo';

export function ConsentForm({
  clientName, clientId, redirectUri, state, scope, codeChallenge, codeChallengeMethod, userEmail,
}: {
  clientName: string;
  clientId: string;
  redirectUri: string;
  state: string;
  scope: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  userEmail: string;
}) {
  const scopeList = scope.split(' ').filter(Boolean);
  return (
    <form method="POST" action="/api/oauth/authorize" className="glass-card !p-8 max-w-md w-full">
      <div className="flex justify-center mb-6"><PocuLogo size={40} /></div>
      <h1 className="text-[22px] font-semibold tracking-tight mb-2 text-center">Вход в {clientName}</h1>
      <p className="text-[13px] text-[var(--color-pocu-muted)] text-center mb-6">
        {clientName} запрашивает доступ к вашему Pocu ID
      </p>
      <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 mb-6">
        <div className="text-[10.5px] uppercase tracking-[0.14em] text-[var(--color-pocu-muted)] mb-2">Вы войдёте как</div>
        <div className="text-[13.5px] font-medium mb-4">{userEmail}</div>
        <div className="text-[10.5px] uppercase tracking-[0.14em] text-[var(--color-pocu-muted)] mb-2">Разрешения</div>
        <ul className="text-[12.5px] space-y-1">
          {scopeList.includes('openid') && <li>· Подтвердить вашу личность</li>}
          {scopeList.includes('profile') && <li>· Имя, username и аватар</li>}
          {scopeList.includes('email') && <li>· Email</li>}
        </ul>
      </div>
      <input type="hidden" name="client_id" value={clientId} />
      <input type="hidden" name="redirect_uri" value={redirectUri} />
      <input type="hidden" name="state" value={state} />
      <input type="hidden" name="scope" value={scope} />
      <input type="hidden" name="code_challenge" value={codeChallenge} />
      <input type="hidden" name="code_challenge_method" value={codeChallengeMethod} />
      <button type="submit" name="action" value="allow" className="btn-primary">Разрешить</button>
      <button type="submit" name="action" value="deny" className="mt-3 w-full py-3 rounded-xl border border-white/[0.08] text-[13px] text-[var(--color-pocu-muted)] hover:text-white">
        Отмена
      </button>
    </form>
  );
}