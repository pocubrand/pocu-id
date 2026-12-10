'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { getSupabaseBrowser } from '@/lib/supabase-browser';

export default function DashboardPage() {
  const [profile,setProfile] = useState<any>(null);
  const [apps,setApps] = useState<any[]>([]);
  const [notifications,setNotifications] = useState<any[]>([]);
  const [loading,setLoading] = useState(true);
  useEffect(() => {
    const supabase = getSupabaseBrowser();
    supabase.auth.getUser().then(async ({data:{user}}) => {
      if (!user) return;
      const [p,a,n] = await Promise.all([
        supabase.from('pocu_id_profiles').select('*').eq('id',user.id).maybeSingle(),
        supabase.from('pocu_id_connected_apps').select('*').eq('user_id',user.id).is('revoked_at',null),
        supabase.from('pocu_id_notifications').select('*').eq('user_id',user.id).is('read_at',null).order('created_at',{ascending:false}).limit(5),
      ]);
      setProfile(p.data); setApps(a.data ?? []); setNotifications(n.data ?? []); setLoading(false);
    });
  },[]);
  if(loading) return <div className="h-64 animate-pulse rounded-2xl bg-white/[0.03]"/>;
  const name = profile?.display_name || profile?.username || 'Пользователь';
  return <div className="fade-up">
    <div className="mb-9"><span className="text-[10px] font-semibold uppercase tracking-[.18em] text-[var(--color-pocu-muted)]">Личный кабинет</span><h1 className="mt-2 text-3xl font-semibold">{name}</h1><p className="mt-2 text-sm text-[var(--color-pocu-muted)]">Рады видеть вас в Pocu ID — едином аккаунте экосистемы.</p></div>
    <div className="mb-8 grid gap-4 sm:grid-cols-3">
      <Stat label="Email" value={profile?.email_verified ? 'Подтверждён' : 'Не подтверждён'}/>
      <Stat label="Подключено продуктов" value={String(apps.length)}/>
      <Stat label="Непрочитанные уведомления" value={String(notifications.length)}/>
    </div>
    <section className="glass-card !p-6"><div className="mb-4 flex items-center justify-between"><h2 className="font-semibold">Информация об аккаунте</h2><Link className="text-xs text-[var(--color-pocu-muted)] hover:text-white" href="/dashboard/profile">Изменить</Link></div><div className="grid gap-4 sm:grid-cols-2"><Info label="Email" value={profile?.id ? 'Подтверждение через Supabase Auth' : '—'}/><Info label="Имя пользователя" value={profile?.username ? '@'+profile.username : '—'}/><Info label="Уникальный ID" value={profile?.id ?? '—'}/><Info label="Создан" value={profile?.created_at ? new Date(profile.created_at).toLocaleDateString('ru-RU') : '—'}/></div></section>
    <section className="glass-card !p-6 mt-6"><div className="mb-3 flex justify-between"><h2 className="font-semibold">Последние уведомления</h2><Link href="/dashboard/notifications" className="text-xs text-[var(--color-pocu-muted)]">Все</Link></div>{notifications.length ? notifications.map(n=><div key={n.id} className="border-t border-white/[0.06] py-3"><div className="text-sm">{n.title}</div><p className="mt-1 text-xs text-[var(--color-pocu-muted)]">{n.body}</p></div>) : <p className="text-sm text-[var(--color-pocu-muted)]">Новых уведомлений нет.</p>}</section>
  </div>;
}
function Stat({label,value}:{label:string;value:string}) { return <div className="glass-card !p-5"><div className="text-2xl font-semibold">{value}</div><div className="mt-2 text-xs text-[var(--color-pocu-muted)]">{label}</div></div> }
function Info({label,value}:{label:string;value:string}) { return <div><div className="text-[10px] uppercase tracking-widest text-[var(--color-pocu-muted)]">{label}</div><div className="mt-1 break-all text-sm">{value}</div></div> }
