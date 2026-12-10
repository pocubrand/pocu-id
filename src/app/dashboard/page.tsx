'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { getSupabaseBrowser } from '@/lib/supabase-browser';

type Profile = { id:string; username:string; display_name:string|null; email:string|null; email_verified:boolean; created_at:string; avatar_url:string|null };
export default function DashboardPage() {
  const router = useRouter();
  const [profile,setProfile]=useState<Profile|null>(null);
  const [apps,setApps]=useState<any[]>([]);
  const [notifications,setNotifications]=useState<any[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    const supabase=getSupabaseBrowser();
    supabase.auth.getUser().then(async({data:{user},error:authError})=>{
      if(!active)return;
      if(authError||!user){router.replace('/login');return;}
      const [p,a,n]=await Promise.all([
        supabase.from('pocu_id_profiles').select('id,username,display_name,email,email_verified,created_at,avatar_url').eq('id',user.id).maybeSingle(),
        supabase.from('pocu_id_connected_apps').select('id,app_slug,connected_at').eq('user_id',user.id).is('revoked_at',null),
        supabase.from('pocu_id_notifications').select('id,title,body,created_at').eq('user_id',user.id).is('read_at',null).order('created_at',{ascending:false}).limit(5),
      ]);
      if(!active)return;
      if(p.error)setError(p.error.message);
      setProfile(p.data as Profile|null);setApps(a.data??[]);setNotifications(n.data??[]);setLoading(false);
    }).catch(()=>{if(active){setError('Не удалось загрузить данные аккаунта.');setLoading(false);}});
    return()=>{active=false;};
  },[router]);
  if(loading)return <div className="h-64 animate-pulse rounded-2xl bg-white/[0.03]"/>;
  if(!profile)return <div className="glass-card !p-6"><p className="text-sm text-red-300">{error||'Профиль не найден. Попробуйте войти снова.'}</p><Link className="mt-4 inline-block text-sm text-[#a78bfa]" href="/login">Перейти ко входу</Link></div>;
  const name=profile.display_name||profile.username||'Пользователь';
  return <div className="fade-up">
    <div className="mb-9"><span className="text-[10px] font-semibold uppercase tracking-[.18em] text-[var(--color-pocu-muted)]">Личный кабинет</span><h1 className="mt-2 text-3xl font-semibold">{name}</h1><p className="mt-2 text-sm text-[var(--color-pocu-muted)]">Рады видеть вас в Pocu ID — едином аккаунте экосистемы.</p></div>
    {error&&<p className="mb-4 text-sm text-amber-300">{error}</p>}
    <div className="mb-8 grid gap-4 sm:grid-cols-3">
      <Stat label="Email" value={profile.email_verified?'Подтверждён':'Не подтверждён'}/>
      <Stat label="Подключено продуктов" value={String(apps.length)}/>
      <Stat label="Непрочитанные уведомления" value={String(notifications.length)}/>
    </div>
    <section className="glass-card !p-6"><div className="mb-4 flex items-center justify-between"><h2 className="font-semibold">Информация об аккаунте</h2><Link className="text-xs text-[var(--color-pocu-muted)] hover:text-white" href="/dashboard/profile">Изменить</Link></div><div className="grid gap-4 sm:grid-cols-2"><Info label="Email" value={profile.email??'—'}/><Info label="Имя пользователя" value={'@'+profile.username}/><Info label="Уникальный ID" value={profile.id}/><Info label="Создан" value={new Date(profile.created_at).toLocaleDateString('ru-RU')}/></div></section>
    <section className="glass-card !p-6 mt-6"><div className="mb-3 flex justify-between"><h2 className="font-semibold">Последние уведомления</h2><Link href="/dashboard/notifications" className="text-xs text-[var(--color-pocu-muted)]">Все</Link></div>{notifications.length?notifications.map(n=><div key={n.id} className="border-t border-white/[0.06] py-3"><div className="text-sm">{n.title}</div><p className="mt-1 text-xs text-[var(--color-pocu-muted)]">{n.body}</p></div>):<p className="text-sm text-[var(--color-pocu-muted)]">Новых уведомлений нет.</p>}</section>
  </div>;
}
function Stat({label,value}:{label:string;value:string}){return <div className="glass-card !p-5"><div className="text-2xl font-semibold">{value}</div><div className="mt-2 text-xs text-[var(--color-pocu-muted)]">{label}</div></div>}
function Info({label,value}:{label:string;value:string}){return <div><div className="text-[10px] uppercase tracking-widest text-[var(--color-pocu-muted)]">{label}</div><div className="mt-1 break-all text-sm">{value}</div></div>}
