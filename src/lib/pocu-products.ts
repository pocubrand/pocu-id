// src/lib/pocu-products.ts
export type PocuProductStatus = 'available' | 'dev' | 'coming-soon';

export const POCU_PRODUCTS = [
  {
    slug: 'market',
    name: 'Pocu Market',
    description: 'Маркетплейс товаров и услуг',
    scopes: ['profile', 'email'],
    color: '#886BF2',
    status: 'dev' as PocuProductStatus,
  },
  {
    slug: 'music',
    name: 'Pocu Music',
    description: 'Стриминг музыки',
    scopes: ['openid', 'profile', 'email'],
    color: '#5EADF2',
    status: 'available' as PocuProductStatus,
  },
  {
    slug: 'label',
    name: 'Pocu Label',
    description: 'Музыкальных лейбл',
    scopes: ['profile'],
    color: '#8979F2',
    status: 'dev' as PocuProductStatus,
  },
  {
    slug: 'studio',
    name: 'Pocu Studio',
    description: 'Инструменты для создания контента',
    scopes: ['profile'],
    color: '#63BBF2',
    status: 'dev' as PocuProductStatus,
  },
  {
    slug: 'connect',
    name: 'Pocu Connect',
    description: 'Мессенджер и социальная сеть',
    scopes: ['profile', 'email'],
    color: '#886BF2',
    status: 'dev' as PocuProductStatus,
  },
  {
    slug: 'academy',
    name: 'Pocu Academy',
    description: 'Образовательная платформа',
    scopes: ['profile', 'email'],
    color: '#5EADF2',
    status: 'dev' as PocuProductStatus,
  },
] as const;

export type PocuProductSlug = typeof POCU_PRODUCTS[number]['slug'];

export function findProduct(slug: string) {
  return POCU_PRODUCTS.find((p) => p.slug === slug);
}