'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { getSupabaseBrowser } from '@/lib/supabase-browser';
import { SessionsPanel } from '@/features/dashboard/SessionsPanel';

type MfaFactor = { id: string; status: 'verified' | 'unverified' };

export default function SecurityPage() {
  const router = useRouter();
  const supabase = getSupabaseBrowser();
  const [factor, setFactor] = useState<MfaFactor | null>(null);
  const [qr, setQr] = useState('');
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [disableChallengeId, setDisableChallengeId] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!active) return;
      if (!user) {
        router.replace('/login');
        return;
      }
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (!active) return;
      if (error) setMessage('Не удалось загрузить настройки 2FA. Попробуйте обновить страницу.');
      const totpFactors = data?.totp as MfaFactor[] | undefined;
      setFactor(
        totpFactors?.find((item) => item.status === 'verified') ??
        totpFactors?.find((item) => item.status === 'unverified') ??
        null,
      );
      setLoading(false);
    });
    return () => { active = false; };
  }, [router, supabase]);

  async function enroll() {
    setBusy(true);
    setMessage('');
    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      issuer: 'Pocu ID',
      friendlyName: 'Pocu ID',
    });
    if (error) {
      setMessage(error.message);
    } else {
      setFactor({ id: data.id, status: 'unverified' });
      setQr(data.totp.qr_code);
      setSecret(data.totp.secret);
    }
    setBusy(false);
  }

  async function verifyEnrollment() {
    if (!factor?.id) return;
    setBusy(true);
    setMessage('');
    const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId: factor.id });
    if (challengeError) {
      setMessage(challengeError.message);
      setBusy(false);
      return;
    }
    const { error } = await supabase.auth.mfa.verify({
      factorId: factor.id,
      challengeId: challenge.id,
      code,
    });
    if (error) {
      setMessage(error.message);
    } else {
      setQr('');
      setSecret('');
      setCode('');
      setFactor({ ...factor, status: 'verified' });
      setMessage('Двухфакторная защита включена.');
    }
    setBusy(false);
  }

  async function disable() {
    if (!factor?.id) return;
    setBusy(true);
    setMessage('');
    // Require a fresh TOTP challenge even when this session already has aal2.
    // An old aal2 session alone must not be sufficient to disable the second factor.
    const { data: challenge, error } = await supabase.auth.mfa.challenge({ factorId: factor.id });
    if (error) {
      setMessage(error.message);
    } else {
      setDisableChallengeId(challenge.id);
      setDisableCode('');
      setMessage('Подтвердите отключение новым кодом из приложения-аутентификатора.');
    }
    setBusy(false);
  }

  async function confirmDisable(e: React.FormEvent) {
    e.preventDefault();
    if (!factor?.id || !disableChallengeId) return;
    setBusy(true);
    setMessage('');
    const { error: verifyError } = await supabase.auth.mfa.verify({
      factorId: factor.id,
      challengeId: disableChallengeId,
      code: disableCode,
    });
    if (verifyError) {
      setMessage(verifyError.message);
      setBusy(false);
      return;
    }
    await unenrollFactor();
  }

  async function unenrollFactor(successMessage = 'Двухфакторная защита отключена.') {
    if (!factor?.id) return;
    const { error } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
    if (error) {
      setMessage(error.message);
    } else {
      setFactor(null);
      setDisableChallengeId(null);
      setDisableCode('');
      setQr('');
      setSecret('');
      setCode('');
      setMessage(successMessage);
    }
    setBusy(false);
  }

  async function updatePassword(e: React.FormEvent) {
    e.preventDefault();
    if (
      password.length < 10 ||
      !/[a-z]/.test(password) ||
      !/[A-Z]/.test(password) ||
      !/[0-9]/.test(password)
    ) {
      setMessage('Пароль должен содержать минимум 10 символов, строчную и заглавную букву и цифру.');
      return;
    }
    setBusy(true);
    setMessage('');
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      setMessage(error.message);
    } else {
      const { error: revokeError } = await supabase.auth.signOut({ scope: 'others' });
      setMessage(revokeError
        ? 'Пароль обновлён, но завершить остальные сеансы не удалось: ' + revokeError.message
        : 'Пароль обновлён. Остальные сеансы завершены.');
      setPassword('');
    }
    setBusy(false);
  }

  async function logoutEverywhere() {
    const confirmed = window.confirm('Выйти из Pocu ID на всех устройствах, включая это? Для повторного входа потребуется авторизация.');
    if (!confirmed) return;
    setBusy(true);
    setMessage('');
    const { error } = await supabase.auth.signOut({ scope: 'global' });
    if (error) {
      setMessage('Не удалось завершить все сеансы. ' + error.message);
      setBusy(false);
      return;
    }
    router.replace('/login');
  }

  if (loading) return <div className="h-48 animate-pulse rounded-2xl bg-white/[0.03]" />;

  return (
    <div className="dashboard-page dashboard-security-page fade-up">
      <header className="dashboard-page-heading">
        <div>
          <span className="dashboard-page-eyebrow">ЗАЩИТА АККАУНТА</span>
          <h1>Безопасность</h1>
          <p>Управляйте устройствами, паролем и двухфакторной защитой Pocu ID.</p>
        </div>
      </header>

      <div className="dashboard-security-sessions">
        <SessionsPanel />
      </div>
      <div className="dashboard-security-grid">

      <section className="glass-card dashboard-security-card">
        <h2 className="font-semibold">Двухфакторная аутентификация</h2>
        <p className="my-3 text-sm text-[var(--color-pocu-muted)]">
          {factor?.status === 'verified'
            ? 'Защита включена.'
            : factor?.status === 'unverified'
              ? 'Настройка 2FA была начата, но не завершена. Отсканируйте QR-код заново, начав настройку ещё раз.'
              : 'Добавьте второй фактор через приложение-аутентификатор.'}
        </p>

        {!factor ? (
          <button className="btn-primary !w-auto px-5" onClick={enroll} disabled={busy}>
            {busy ? 'Подготавливаем…' : 'Настроить 2FA'}
          </button>
        ) : factor.status === 'verified' ? (
          disableChallengeId ? (
            <form onSubmit={confirmDisable} className="space-y-3">
              <label htmlFor="disable-2fa-code" className="block text-xs text-[var(--color-pocu-muted)]">
                Код подтверждения
              </label>
              <input
                id="disable-2fa-code"
                className="glass-input"
                value={disableCode}
                onChange={(event) => setDisableCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="000000"
              />
              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={busy || disableCode.length !== 6} className="btn-primary !w-auto px-5">
                  {busy ? 'Проверяем…' : 'Подтвердить отключение'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => { setDisableChallengeId(null); setDisableCode(''); setMessage(''); }}
                  className="rounded-xl border border-white/10 px-4 py-2 text-xs text-[var(--color-pocu-muted)]"
                >
                  Отмена
                </button>
              </div>
            </form>
          ) : (
            <button
              onClick={disable}
              disabled={busy}
              className="rounded-xl border border-red-500/30 px-4 py-2 text-xs text-red-300 disabled:opacity-50"
            >
              {busy ? 'Проверяем…' : 'Отключить 2FA'}
            </button>
          )
        ) : factor.status === 'unverified' && !qr ? (
          <div className="space-y-3">
            <p className="text-sm text-[var(--color-pocu-muted)]">
              Старый QR-код больше недоступен. Удалите незавершённую настройку, чтобы создать новую.
            </p>
            <button
              onClick={() => {
                setBusy(true);
                setMessage('');
                void unenrollFactor('Незавершённая настройка удалена. Теперь можно настроить 2FA заново.');
              }}
              disabled={busy}
              className="rounded-xl border border-red-500/30 px-4 py-2 text-xs text-red-300 disabled:opacity-50"
            >
              {busy ? 'Удаляем…' : 'Удалить незавершённую настройку'}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {qr && (
              <Image
                alt="QR-код для настройки двухфакторной защиты"
                src={qr}
                width={192}
                height={192}
                unoptimized
                className="max-w-48 rounded-lg bg-white p-2"
              />
            )}
            <p className="break-all text-xs text-[var(--color-pocu-muted)]">
              Секрет для ручной настройки: {secret}
            </p>
            <label htmlFor="enroll-2fa-code" className="block text-xs text-[var(--color-pocu-muted)]">
              Код из приложения
            </label>
            <input
              id="enroll-2fa-code"
              className="glass-input"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="000000"
            />
            <button onClick={verifyEnrollment} disabled={busy || code.length !== 6} className="btn-primary !w-auto px-5">
              {busy ? 'Проверяем…' : 'Подтвердить'}
            </button>
          </div>
        )}
      </section>

      <section className="glass-card dashboard-security-card">
        <h2 className="mb-4 font-semibold">Смена пароля</h2>
        <form onSubmit={updatePassword} className="space-y-3">
          <input
            type="password"
            className="glass-input"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={10}
            autoComplete="new-password"
            placeholder="Новый пароль (минимум 10 символов)"
          />
          <p className="text-xs text-[var(--color-pocu-muted)]">
            Не менее 10 символов, включая строчную и заглавную букву и цифру.
          </p>
          <button
            disabled={busy || password.length < 10 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)}
            className="btn-primary !w-auto px-5"
          >
            {busy ? 'Сохраняем…' : 'Обновить пароль'}
          </button>
        </form>
      </section>
      </div>

      <section className="glass-card dashboard-security-logout">
        <h2 className="font-semibold">Выход на всех устройствах</h2>
        <p className="my-3 text-sm text-[var(--color-pocu-muted)]">
          Завершить все сеансы Pocu ID, включая текущее устройство. Для следующего входа потребуется авторизация заново.
        </p>
        <button
          onClick={logoutEverywhere}
          disabled={busy}
          className="dashboard-security-danger-button rounded-xl border border-red-500/30 px-4 py-2 text-sm font-semibold text-red-300 disabled:opacity-50"
        >
          {busy ? 'Выполняем…' : 'Выйти на всех устройствах'}
        </button>
      </section>

      {message && (
        <p role="status" aria-live="polite" className="mt-4 text-sm text-[var(--color-pocu-muted)]">
          {message}
        </p>
      )}
    </div>
  );
}
