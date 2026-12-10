// src/lib/auth/totp.ts
import { generateSecret as otpGenerateSecret, generateSync, verifySync, generateURI } from 'otplib';
import { randomBytes } from 'crypto';
import { hashPassword, verifyPassword } from './password';

const ISSUER = 'Pocu ID';

// Настройки TOTP: 6 цифр, шаг 30 сек, окно ±1
const TOTP_OPTIONS = {
  digits: 6,
  step: 30,
  window: 1,
} as const;

export function generateSecret(): string {
  return otpGenerateSecret();
}

export function getOtpauthUri(email: string, secret: string): string {
  return generateURI({
    issuer: ISSUER,
    label: email,
    secret,
    ...TOTP_OPTIONS,
  });
}

export function verifyTotp(secret: string, code: string): boolean {
  try {
    const result = verifySync({ secret, token: code, ...TOTP_OPTIONS });
    return result.valid;
  } catch {
    return false;
  }
}

// ─── Резервные коды (без изменений) ───
export function generateBackupCode(): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bytes = randomBytes(8);
  let code = '';
  for (let i = 0; i < 8; i++) code += alphabet[bytes[i] % 32];
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export async function hashBackupCode(code: string): Promise<string> {
  return hashPassword(code.toUpperCase().replace(/[^A-Z2-7]/g, ''));
}

export async function verifyBackupCode(
  codeHash: string,
  code: string
): Promise<boolean> {
  return verifyPassword(codeHash, code.toUpperCase().replace(/[^A-Z2-7]/g, ''));
}