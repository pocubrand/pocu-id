// src/lib/auth/schemas.ts
import { z } from 'zod';

export const registerSchema = z.object({
  email: z.string().email('Некорректный email').toLowerCase(),
  username: z
    .string()
    .min(3, 'Минимум 3 символа')
    .max(30, 'Максимум 30 символов')
    .regex(
      /^[a-zA-Z0-9_]+$/,
      'Только латиница, цифры и подчёркивание'
    )
    .toLowerCase(),
  password: z
    .string()
    .min(10, 'Минимум 10 символов')
    .max(128, 'Максимум 128 символов')
    .regex(/[a-z]/, 'Нужна строчная буква')
    .regex(/[A-Z]/, 'Нужна заглавная буква')
    .regex(/[0-9]/, 'Нужна цифра'),
  displayName: z.string().min(1).max(50).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.string().email('Некорректный email').toLowerCase(),
  password: z.string().min(1, 'Введите пароль'),
});

export type LoginInput = z.infer<typeof loginSchema>;