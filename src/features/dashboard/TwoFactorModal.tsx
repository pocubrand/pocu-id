// src/features/dashboard/TwoFactorModal.tsx
'use client';

import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { XIcon, LockIcon } from '@/shared/ui/icons';

type Step = 'intro' | 'scan' | 'codes' | 'disable';

export function TwoFactorModal({
  enabled,
  onClose,
  onChanged,
}: {
  enabled: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [step, setStep] = useState<Step>(enabled ? 'disable' : 'intro');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [otpauthUri, setOtpauthUri] = useState('');
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  async function startSetup() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/security/2fa/setup', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? 'Не удалось начать настройку');
        return;
      }
      setOtpauthUri(data.otpauthUri);
      setSecret(data.secret);
      setStep('scan');
    } finally {
      setLoading(false);
    }
  }

  async function verifyAndEnable() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/security/2fa/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? 'Не удалось включить 2FA');
        return;
      }
      setBackupCodes(data.backupCodes);
      setStep('codes');
      onChanged();
    } finally {
      setLoading(false);
    }
  }

  async function disable() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/security/2fa/disable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? 'Не удалось отключить');
        return;
      }
      onChanged();
      onClose();
    } finally {
      setLoading(false);
    }
  }

  async function downloadCodes() {
    const text = `Pocu ID — резервные коды\n\n${backupCodes.join('\n')}\n\nКаждый код одноразовый.`;
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pocu-id-backup-codes.txt';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copyCodes() {
    await navigator.clipboard.writeText(backupCodes.join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  // Если QR-код нужен, но библиотека qrcode.react не установлена — используем SVG-путь
  // (см. npm install qrcode.react ниже)

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="glass-card !p-6 max-w-md w-full relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-2 text-[var(--color-pocu-muted)] hover:text-white rounded-lg"
          aria-label="Закрыть"
        >
          <XIcon size={18} />
        </button>

        {step === 'intro' && (
          <>
            <h2 className="text-[18px] font-semibold">Двухфакторная аутентификация</h2>
            <p className="mt-2 text-[13px] text-[var(--color-pocu-muted)]">
              Добавьте дополнительный уровень защиты. При входе потребуется код из
              приложения-аутентификатора (Google Authenticator, Aegis, 1Password).
            </p>
            <button
              onClick={startSetup}
              disabled={loading}
              className="btn-primary mt-5"
            >
              {loading ? '…' : 'Начать настройку'}
            </button>
          </>
        )}

        {step === 'scan' && (
          <>
            <h2 className="text-[18px] font-semibold">Отсканируйте QR-код</h2>
            <p className="mt-2 text-[13px] text-[var(--color-pocu-muted)]">
              Откройте приложение-аутентификатор и отсканируйте код ниже.
            </p>

            <div className="mt-5 flex justify-center">
              <div className="bg-white p-4 rounded-2xl">
                <QRCodeSVG value={otpauthUri} size={200} level="M" />
              </div>
            </div>

            <details className="mt-4 text-[12px] text-[var(--color-pocu-muted)]">
              <summary className="cursor-pointer">Ввести вручную</summary>
              <code className="block mt-2 p-2 rounded bg-white/[0.04] font-mono break-all">
                {secret}
              </code>
            </details>

            <label className="block mt-5 text-[10.5px] uppercase tracking-[0.14em] text-[var(--color-pocu-muted)] font-medium mb-2">
              6-значный код из приложения
            </label>
            <input
              className="glass-input text-center text-[20px] tracking-[0.5em] font-mono"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              inputMode="numeric"
              maxLength={6}
            />

            {error && (
              <p className="mt-2 text-[12px] text-red-400">{error}</p>
            )}

            <button
              onClick={verifyAndEnable}
              disabled={loading || code.length !== 6}
              className="btn-primary mt-4"
            >
              {loading ? '…' : 'Включить 2FA'}
            </button>
          </>
        )}

        {step === 'codes' && (
          <>
            <h2 className="text-[18px] font-semibold text-emerald-400">
              2FA включена
            </h2>
            <p className="mt-2 text-[13px] text-[var(--color-pocu-muted)]">
              Сохраните резервные коды. Каждый можно использовать{' '}
              <strong className="text-white">один раз</strong>, если потеряете доступ к
              аутентификатору. Больше вы их не увидите.
            </p>

            <div className="mt-4 grid grid-cols-2 gap-2 p-4 rounded-xl bg-white/[0.03] border border-white/[0.06] font-mono text-[13px]">
              {backupCodes.map((c) => (
                <div key={c} className="text-center py-1">
                  {c}
                </div>
              ))}
            </div>

            <div className="mt-4 flex gap-2">
              <button
                onClick={copyCodes}
                className="flex-1 py-2.5 rounded-xl border border-white/[0.08] text-[12.5px] hover:bg-white/[0.04]"
              >
                {copied ? '✓ Скопировано' : 'Копировать'}
              </button>
              <button
                onClick={downloadCodes}
                className="flex-1 py-2.5 rounded-xl border border-white/[0.08] text-[12.5px] hover:bg-white/[0.04]"
              >
                Скачать .txt
              </button>
            </div>

            <button onClick={onClose} className="btn-primary mt-4">
              Готово
            </button>
          </>
        )}

        {step === 'disable' && (
          <>
            <h2 className="text-[18px] font-semibold">Отключить 2FA</h2>
            <p className="mt-2 text-[13px] text-[var(--color-pocu-muted)]">
              Введите текущий код из приложения, чтобы подтвердить действие.
            </p>

            <input
              className="glass-input mt-4 text-center text-[20px] tracking-[0.5em] font-mono"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              inputMode="numeric"
              maxLength={6}
            />

            {error && <p className="mt-2 text-[12px] text-red-400">{error}</p>}

            <button
              onClick={disable}
              disabled={loading || code.length !== 6}
              className="btn-primary mt-4 !bg-none !bg-red-500/80 hover:!bg-red-500"
            >
              {loading ? '…' : 'Отключить 2FA'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}