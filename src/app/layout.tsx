import type { Metadata } from 'next';
import './globals.css';
import { Background } from '@/shared/ui/Background';

export const metadata: Metadata = {
  title: 'Pocu ID — Единый аккаунт экосистемы',
  description: 'Единая система аккаунтов для цифровой экосистемы Pocu',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" data-theme="dark" data-theme-mode="dark" suppressHydrationWarning>
      <head>
        <meta name="darkreader-lock" />
        <link rel="manifest" href="./manifest.json" />
        <meta name="theme-color" content="#04080f" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Pocu ID" />
        <link rel="apple-touch-icon" href="./icons/apple-icon-180.png" />
      </head>
      <body className="min-h-dvh antialiased selection:bg-[#886BF2]/30">
        <Background />
        {children}
      </body>
    </html>
  );
}
