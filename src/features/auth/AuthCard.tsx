'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { PocuLogo } from '@/shared/ui/PocuLogo';
import { getSupabaseBrowser } from '@/lib/supabase-browser';
import { recordPocuIdLogin } from '@/lib/pocu-id-security';

type Mode = 'login' | 'register';

export function AuthCard() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('login');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [showPassword, setShowPassword] = useState(false);
  const [resetMode, setResetMode] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [resetLinkReady, setResetLinkReady] = useState(false);
  const [newPassword, setNewPassword] = useState('');

  const [form, setForm] = useState({
    email: '',
    username: '',
    password: '',
    displayName: '',
  });

  const goAfterAuth = async () => {
    await recordPocuIdLogin();
    const next = new URLSearchParams(window.location.search).get('next');
    if (next) {
      try {
        const target = new URL(next, window.location.origin);
        if (target.origin === window.location.origin && target.pathname.startsWith('/pocu-id/oauth/consent/')) {
          window.location.assign(target.toString());
          return;
        }
      } catch {}
    }
    router.push('/dashboard');
    router.refresh();
  };

  const update =
    (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    const handleCallbackError = (event: Event) => {
      const message = (event as CustomEvent<string>).detail;
      if (message) setError(message);
    };
    window.addEventListener('pocu-auth-callback-error', handleCallbackError);
    return () => window.removeEventListener('pocu-auth-callback-error', handleCallbackError);
  }, []);

  const reset = () => {
    setError(null);
    setFieldErrors({});
  };

  const switchMode = (m: Mode) => {
    if (m === mode) return;
    reset();
    setMode(m);
  };

  // состояние для 2FA
  const [twoFaToken, setTwoFaToken] = useState<string | null>(null);
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [twoFaCode, setTwoFaCode] = useState('');

  // Страховка: если компонент восстановлен из кеша/bfcache с залипшим состоянием,
  // сбрасываем 2FA-шаг при каждом монтировании формы
  useEffect(() => {
    const { data: listener } = getSupabaseBrowser().auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN' && window.location.hash.includes('type=recovery')) {
        setResetMode(true);
        setResetSent(true);
        setResetLinkReady(true);
        setError(null);
      }
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  async function sendPasswordReset() {
    reset(); setLoading(true);
    try {
      const { error } = await getSupabaseBrowser().auth.resetPasswordForEmail(form.email.trim().toLowerCase(), {
        redirectTo: 'https://pocubrand.github.io/pocu-id/login/',
      });
      if (error) throw error;
      setResetSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отправить письмо.');
    } finally { setLoading(false); }
  }

  async function saveNewPassword(e: React.FormEvent) {
    e.preventDefault(); reset(); setLoading(true);
    try {
      if (newPassword.length < 10 || !/[a-z]/.test(newPassword) || !/[A-Z]/.test(newPassword) || !/[0-9]/.test(newPassword)) throw new Error('Минимум 10 символов, строчная и заглавная буква, цифра.');
      const { error } = await getSupabaseBrowser().auth.updateUser({ password: newPassword });
      if (error) throw error;
      const { error: revokeError } = await getSupabaseBrowser().auth.signOut({ scope: 'global' });
      if (revokeError) await getSupabaseBrowser().auth.signOut({ scope: 'local' });
      setResetMode(false); setResetSent(false); setResetLinkReady(false); setNewPassword('');
      setError(revokeError
        ? 'Пароль обновлён, но завершить все сеансы не удалось. Текущий сеанс завершён; войдите заново и проверьте список устройств.'
        : 'Пароль успешно обновлён. Все активные сеансы завершены. Теперь войдите с новым паролем.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось обновить пароль.');
    } finally { setLoading(false); }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    reset();
    setLoading(true);
    try {
      const supabase = getSupabaseBrowser();
      if (mode === 'register') {
        if (!/^[a-zA-Z0-9_]{3,30}$/.test(form.username)) {
          setFieldErrors({ username: ['От 3 до 30 символов: латиница, цифры и подчёркивание'] });
          setError('Проверьте имя пользователя.');
          return;
        }
        if (form.password.length < 10 || !/[a-z]/.test(form.password) ||
            !/[A-Z]/.test(form.password) || !/[0-9]/.test(form.password)) {
          setFieldErrors({ password: ['Минимум 10 символов, строчная и заглавная буква, цифра'] });
          setError('Пароль не соответствует требованиям безопасности.');
          return;
        }
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: form.email.trim().toLowerCase(),
          password: form.password,
          options: {
            data: { username: form.username.trim().toLowerCase(), display_name: form.displayName.trim() || null },
            emailRedirectTo: (() => { const callback = new URL('https://pocubrand.github.io/pocu-id/auth/confirmed/'); const next = new URLSearchParams(window.location.search).get('next'); if (next) { try { const target = new URL(next, 'https://pocubrand.github.io'); if (target.origin === 'https://pocubrand.github.io' && target.pathname.startsWith('/pocu-id/oauth/consent/')) callback.searchParams.set('next', target.pathname + target.search); } catch {} } return callback.toString(); })(),
          },
        });
        if (signUpError) throw signUpError;
        if (!data.session) {
          setError('Аккаунт создан. Подтвердите адрес по ссылке из письма, затем войдите.');
          setMode('login');
          return;
        }
        await goAfterAuth();
        return;
      }
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email: form.email.trim().toLowerCase(), password: form.password,
      });
      if (signInError) throw signInError;
      const { data: assurance, error: assuranceError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assuranceError) throw assuranceError;
      if (assurance.nextLevel === 'aal2' && assurance.currentLevel !== 'aal2') {
        const { data: factors, error: factorsError } = await supabase.auth.mfa.listFactors();
        if (factorsError) throw factorsError;
        const factor = factors.totp.find((item) => item.status === 'verified');
        if (!factor) throw new Error('Не найден подтверждённый фактор двухфакторной защиты.');
        setMfaFactorId(factor.id);
        setTwoFaToken('supabase-mfa');
        return;
      }
      if (!data.session) throw new Error('Сессия не создана. Попробуйте войти ещё раз.');
      await goAfterAuth();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось связаться с Supabase.');
    } finally {
      setLoading(false);
    }
  }

  async function submit2fa(e: React.FormEvent) {
    e.preventDefault();
    if (!twoFaToken || !mfaFactorId) return;
    reset();
    setLoading(true);
    try {
      const supabase = getSupabaseBrowser();
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId: mfaFactorId });
      if (challengeError) throw challengeError;
      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId: mfaFactorId, challengeId: challenge.id, code: twoFaCode.trim(),
      });
      if (verifyError) throw verifyError;
      setTwoFaToken(null);
      setMfaFactorId(null);
      setTwoFaCode('');
      await goAfterAuth();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Неверный код двухфакторной аутентификации.');
    } finally {
      setLoading(false);
    }
  }
  const isLogin = mode === 'login';

  return (
    <div className="min-h-dvh flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-[420px]">
        <div className="flex justify-center mb-10 fade-up">
          <PocuLogo size={44} />
        </div>

        <div className="glass-card fade-up fade-up-delay-1">
          <div className="mb-2">
            <span className="text-[10.5px] font-semibold tracking-[0.18em] text-[var(--color-pocu-muted)] uppercase">
              {isLogin ? 'Добро пожаловать' : 'Новый аккаунт'}
            </span>
          </div>

          <h1 className="text-[26px] sm:text-[28px] font-semibold tracking-tight leading-[1.15] mb-2">
            {isLogin ? 'Войдите в Pocu ID' : 'Создайте Pocu ID'}
          </h1>
          <p className="text-[13.5px] text-[var(--color-pocu-muted)] leading-relaxed mb-8">
            {isLogin
              ? 'Один аккаунт для всех продуктов экосистемы Pocu.'
              : 'Один аккаунт для всех продуктов экосистемы Pocu.'}
          </p>

          <div className="tab-switcher mb-6">
            <div
              className="tab-indicator"
              style={{ transform: isLogin ? 'translateX(0)' : 'translateX(100%)' }}
            />
            <button
              type="button"
              className="tab-button"
              data-active={isLogin}
              onClick={() => switchMode('login')}
            >
              Вход
            </button>
            <button
              type="button"
              className="tab-button"
              data-active={!isLogin}
              onClick={() => switchMode('register')}
            >
              Регистрация
            </button>
          </div>

          {error && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-500/25 bg-red-500/[0.08] px-3.5 py-3 text-[13px] text-red-300/90">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                className="shrink-0 mt-0.5"
              >
                <circle cx="12" cy="12" r="10" />
                <path d="M12 8v4M12 16h.01" />
              </svg>
              <span>{error}</span>
            </div>
          )}

          {resetMode && resetLinkReady ? (
            <form onSubmit={saveNewPassword} className="space-y-4">
              <Field label="Новый пароль" type="password" value={newPassword} onChange={e=>setNewPassword(e.target.value)} placeholder="Минимум 10 символов" autoComplete="new-password" icon={<LockIcon />} />
              <p className="text-[11px] text-[var(--color-pocu-muted)]">Не менее 10 символов, включая строчную и заглавную букву и цифру.</p>
              <button type="submit" disabled={loading || newPassword.length < 10 || !/[a-z]/.test(newPassword) || !/[A-Z]/.test(newPassword) || !/[0-9]/.test(newPassword)} className="btn-primary">{loading ? 'Сохраняем…' : 'Сохранить новый пароль'}</button>
            </form>
          ) : resetMode ? (
            <form onSubmit={(e)=>{e.preventDefault();void sendPasswordReset();}} className="space-y-4">
              <p className="text-sm text-[var(--color-pocu-muted)]">{resetSent ? 'Письмо отправлено. Откройте ссылку из письма на этом устройстве, чтобы задать новый пароль.' : 'Укажите email аккаунта. Мы отправим ссылку для восстановления пароля.'}</p>
              <Field label="Email" type="email" value={form.email} onChange={update('email')} placeholder="you@example.com" autoComplete="email" icon={<MailIcon />} />
              <button type="submit" disabled={loading || !form.email.trim() || resetSent} className="btn-primary">{loading ? 'Отправляем…' : resetSent ? 'Письмо отправлено' : 'Отправить ссылку'}</button>
              <button type="button" onClick={()=>{setResetMode(false);setResetSent(false);setResetLinkReady(false);reset();}} className="pocu-text-action w-full text-xs text-[var(--color-pocu-muted)]">Вернуться ко входу</button>
            </form>
          ) : twoFaToken ? (
            <form onSubmit={submit2fa} className="space-y-4">
              <div>
                <label className="block text-[10.5px] uppercase tracking-[0.14em] text-[var(--color-pocu-muted)] font-medium mb-2">
                  Код из приложения
                </label>
                <input
                  className="glass-input text-center text-[20px] tracking-[0.5em] font-mono"
                  value={twoFaCode}
                  onChange={(e) =>
                    setTwoFaCode(
                      e.target.value.replace(/[^0-9A-Za-z-]/g, '').slice(0, 20)
                    )
                  }
                  placeholder="000000"
                  autoFocus
                />
                <p className="mt-2 text-[11.5px] text-[var(--color-pocu-muted)]">
                  Введите актуальный 6-значный код из приложения-аутентификатора.
                </p>
              </div>

              <button type="submit" disabled={loading} className="btn-primary">
                {loading ? 'Проверяем…' : 'Подтвердить'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTwoFaToken(null);
                  setTwoFaCode('');
                  reset();
                }}
                className="pocu-text-action w-full text-[12.5px] text-[var(--color-pocu-muted)] hover:text-white"
              >
                ← Вернуться к вводу пароля
              </button>
            </form>
          ) : (
            <>
              <form onSubmit={onSubmit}>
                <div className="mb-3.5">
                  <Field
                    label="Email"
                    type="email"
                    value={form.email}
                    onChange={update('email')}
                    placeholder="you@example.com"
                    autoComplete="email"
                    icon={<MailIcon />}
                    errors={fieldErrors.email}
                  />
                </div>

                <Collapse open={!isLogin}>
                  <Field
                    label="Имя пользователя"
                    type="text"
                    value={form.username}
                    onChange={update('username')}
                    placeholder="pocu_user"
                    autoComplete="username"
                    icon={<UserIcon />}
                    errors={fieldErrors.username}
                    disabled={isLogin}
                  />
                </Collapse>

                <div className="mb-3.5">
                  <Field
                    label="Пароль"
                    type={showPassword ? 'text' : 'password'}
                    value={form.password}
                    onChange={update('password')}
                    placeholder="••••••••••"
                    autoComplete={isLogin ? 'current-password' : 'new-password'}
                    icon={<LockIcon />}
                    errors={fieldErrors.password}
                    labelRight={
                      isLogin ? (
                        <button
                          type="button"
                          onClick={() => { reset(); setResetMode(true); }}
                          className="pocu-text-action text-[12px] text-[var(--color-pocu-muted)] hover:text-[var(--color-pocu-text)] transition-colors"
                        >
                          Забыли пароль?
                        </button>
                      ) : null
                    }
                    rightAction={
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="text-[var(--color-pocu-muted)] hover:text-[var(--color-pocu-text)] transition-colors"
                        tabIndex={-1}
                        aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                      >
                        {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                      </button>
                    }
                  />
                </div>

                <Collapse open={!isLogin}>
                  <Field
                    label="Отображаемое имя"
                    type="text"
                    value={form.displayName}
                    onChange={update('displayName')}
                    placeholder="Необязательно"
                    autoComplete="nickname"
                    icon={<SparkleIcon />}
                    errors={fieldErrors.displayName}
                    disabled={isLogin}
                  />
                </Collapse>

                <button type="submit" disabled={loading} className="btn-primary mt-3">
                  {loading ? (
                    <span className="flex items-center gap-2">
                      <Spinner />
                      <span>{isLogin ? 'Входим…' : 'Создаём…'}</span>
                    </span>
                  ) : (
                    <span>{isLogin ? 'Войти' : 'Создать аккаунт'}</span>
                  )}
                </button>
              </form>

              <div className="mt-7 pt-6 border-t border-white/[0.05] text-center">
                <span className="text-[13px] text-[var(--color-pocu-muted)]">
                  {isLogin ? 'Впервые в Pocu? ' : 'Уже есть аккаунт? '}
                </span>
                <button
                  type="button"
                  onClick={() => switchMode(isLogin ? 'register' : 'login')}
                  className="pocu-text-action text-[13px] font-medium text-[#a78bfa] hover:text-[#c4b5fd] transition-colors"
                >
                  {isLogin ? 'Создать аккаунт' : 'Войти'}
                </button>
              </div>
            </>
          )}
        </div>

        <div className="mt-10 fade-up fade-up-delay-2 text-center">
          <p className="text-[10.5px] tracking-[0.2em] uppercase text-[var(--color-pocu-muted)]/55 font-medium">
            Экосистема Pocu
          </p>
          <p className="mt-2 text-[12px] text-[var(--color-pocu-muted)]/70 tracking-wide">
            Market · Music · Label · Studio · Connect · Academy
          </p>
        </div>
      </div>
    </div>
  );
}

/* ─────────── Collapse wrapper ─────────── */

function Collapse({
  open,
  children,
}: {
  open: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateRows: open ? '1fr' : '0fr',
        transition: 'grid-template-rows 0.42s cubic-bezier(0.4, 0, 0.2, 1)',
        willChange: 'grid-template-rows',
      }}
    >
      <div style={{ overflow: 'hidden', minHeight: 0 }}>
        <div className="pb-3.5">{children}</div>
      </div>
    </div>
  );
}

/* ─────────── Field ─────────── */

function Field(props: {
  label: string;
  labelRight?: React.ReactNode;
  type: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  placeholder?: string;
  autoComplete?: string;
  icon?: React.ReactNode;
  errors?: string[];
  rightAction?: React.ReactNode;
  disabled?: boolean;
}) {
  const { label, labelRight, errors, icon, rightAction, ...rest } = props;
  return (
    <div>
      <div className="flex items-baseline justify-between mb-2">
        <label className="block text-[10.5px] uppercase tracking-[0.14em] text-[var(--color-pocu-muted)] font-medium">
          {label}
        </label>
        {labelRight}
      </div>
      <div className="input-wrap">
        {icon && <span className="icon">{icon}</span>}
        <input
          className={`glass-input ${errors?.length ? 'has-error' : ''} ${
            rightAction ? 'pr-11' : ''
          }`}
          {...rest}
        />
        {rightAction && (
          <div className="absolute right-3.5 top-1/2 -translate-y-1/2 flex items-center">
            {rightAction}
          </div>
        )}
      </div>
      {errors?.map((msg) => (
        <p key={msg} className="mt-1.5 text-[11.5px] text-red-400/90">
          {msg}
        </p>
      ))}
    </div>
  );
}

/* ─────────── Icons ─────────── */

function MailIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <path d="m2 7 10 6 10-6" />
    </svg>
  );
}
function UserIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </svg>
  );
}
function LockIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}
function SparkleIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />
    </svg>
  );
}
function EyeIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}
function EyeOffIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9.9 4.24A10.94 10.94 0 0 1 12 4c6.5 0 10 7 10 7a17.3 17.3 0 0 1-3.16 4.19M6.61 6.61A17.3 17.3 0 0 0 2 12s3.5 7 10 7a10.94 10.94 0 0 0 5.39-1.39" />
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
      <path d="M2 2l20 20" />
    </svg>
  );
}
function Spinner() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" className="animate-spin">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" opacity="0.25" />
      <path d="M22 12a10 10 0 0 1-10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}