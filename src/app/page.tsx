'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
export default function Home() {
  const router = useRouter();
  useEffect(() => { router.replace('/login'); }, [router]);
  return <div className="min-h-dvh flex items-center justify-center text-sm text-[var(--color-pocu-muted)]">Загрузка Pocu ID…</div>;
}
