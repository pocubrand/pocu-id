import type { Metadata, Viewport } from 'next';
import { Montserrat } from 'next/font/google';
import './globals.css';
import { Background } from '@/shared/ui/Background';
import { ThemeSync } from '@/shared/ui/ThemeSync';

const montserrat = Montserrat({
  subsets: ['latin', 'cyrillic'],
  weight: ['300', '400', '500', '600', '700'],
  variable: '--font-montserrat',
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: 'Pocu ID — Единый аккаунт экосистемы',
  description: 'Единая система аккаунтов для цифровой экосистемы Pocu',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="ru"
      className={montserrat.variable}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: "(function(){try{var m=localStorage.getItem('pocu-id-theme')||'dark';var t=m==='system'?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):m;document.documentElement.dataset.themeMode=m;document.documentElement.dataset.theme=t;}catch(e){}})();" }} />
        <meta name="darkreader-lock" />
        <link rel="manifest" href="/pocu-id/manifest.json" />
        <link rel="icon" type="image/svg+xml" href="/pocu-id/favicon.svg" />
        <meta name="theme-color" content="#04080f" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Pocu ID" />
        <link rel="apple-touch-icon" href="/pocu-id/icons/apple-icon-180.png" />
      </head>
      <body className="min-h-dvh antialiased selection:bg-[#886BF2]/30">
        <ThemeSync />
        <Background />
        {children}
      </body>
    </html>
  );
}


