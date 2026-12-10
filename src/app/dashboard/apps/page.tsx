'use client';
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {getSupabaseBrowser} from '@/lib/supabase-browser';
type App={id:string;app_slug:string;scopes:string[];connected_at:string};
export default function AppsPage(){
 const router=useRouter();const [apps,setApps]=useState<App[]|null>(null);const [error,setError]=useState('');
 useEffect(()=>{let active=true;const c=getSupabaseBrowser();c.auth.getUser().then(async({data:{user}})=>{if(!active)return;if(!user){router.replace('/login');return;}const {data,error}=await c.from('pocu_id_connected_apps').select('id,app_slug,scopes,connected_at').eq('user_id',user.id).is('revoked_at',null).order('connected_at',{ascending:false});if(!active)return;if(error)setError(error.message);setApps(data??[]);});return()=>{active=false;};},[router]);
 async function revoke(id:string){const {error}=await getSupabaseBrowser().from('pocu_id_connected_apps').update({revoked_at:new Date().toISOString()}).eq('id',id);if(error)setError(error.message);else setApps(v=>v?.filter(a=>a.id!==id)??[]);}
 if(!apps)return <div className="h-48 animate-pulse rounded-2xl bg-white/[0.03]"/>;
 return <div className="fade-up"><h1 className="text-3xl font-semibold">Приложения</h1><p className="mb-8 mt-2 text-sm text-[var(--color-pocu-muted)]">Продукты, подключённые к вашему Pocu ID.</p>{error&&<p className="mb-4 text-sm text-red-300">{error}</p>}<div className="glass-card !p-6">{apps.length?apps.map(a=><div key={a.id} className="flex items-center justify-between gap-3 border-b border-white/[0.06] py-3 last:border-0"><div><div className="font-medium">{a.app_slug}</div><div className="mt-1 text-xs text-[var(--color-pocu-muted)]">Подключено {new Date(a.connected_at).toLocaleDateString('ru-RU')} · {a.scopes.join(', ')}</div></div><button onClick={()=>revoke(a.id)} className="shrink-0 rounded-lg border border-red-500/25 px-3 py-2 text-xs text-red-300">Отозвать</button></div>):<p className="text-sm text-[var(--color-pocu-muted)]">Пока нет подключённых приложений.</p>}</div></div>;
}
