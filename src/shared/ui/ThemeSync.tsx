'use client';
import { useEffect } from 'react';
import { getSupabaseBrowser } from '@/lib/supabase-browser';
type ThemeMode = 'dark' | 'light' | 'system';
function apply(mode: ThemeMode) {
  try { localStorage.setItem('pocu-id-theme', mode); } catch {}
  const theme = mode === 'system' ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : mode;
  document.documentElement.dataset.themeMode = mode;
  document.documentElement.dataset.theme = theme;
}
export function ThemeSync() {
  useEffect(() => {
    const supabase = getSupabaseBrowser(); let active = true;
    const sync = async (userId?: string) => {
      if (!userId) return;
      const { data } = await supabase.from('pocu_id_user_settings').select('theme').eq('user_id', userId).maybeSingle();
      if (!active || !data?.theme) return;
      if (['dark', 'light', 'system'].includes(data.theme)) apply(data.theme as ThemeMode);
    };
    supabase.auth.getSession().then(({ data }) => { if (active) void sync(data.session?.user.id); });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => { if (session) void sync(session.user.id); });
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemChange = () => { if (document.documentElement.dataset.themeMode === 'system') apply('system'); };
    media.addEventListener('change', onSystemChange);
    return () => { active = false; listener.subscription.unsubscribe(); media.removeEventListener('change', onSystemChange); };
  }, []);
  return null;
}
