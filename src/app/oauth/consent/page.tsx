'use client';
import {Suspense,useEffect,useState} from 'react';
import {useSearchParams} from 'next/navigation';
import {getSupabaseBrowser} from '@/lib/supabase-browser';
function ConsentContent(){
 const params=useSearchParams();const [user,setUser]=useState<any>(null);const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 const clientId=params.get('client_id')??'';const redirectUri=params.get('redirect_uri')??'';const state=params.get('state')??'';const scope=params.get('scope')??'openid profile email';const challenge=params.get('code_challenge')??'';const method=params.get('code_challenge_method')??'';const nonce=params.get('nonce')??'';
 useEffect(()=>{let active=true;getSupabaseBrowser().auth.getUser().then(({data})=>{if(!active)return;if(!data.user){const next=window.location.pathname+window.location.search;window.location.href='/pocu-id/login/?next='+encodeURIComponent(next);}else setUser(data.user);});return()=>{active=false;};},[]);
 function returnError(reason:string){setError('Вы отменили подключение.');}
 async function decide(allow:boolean){
  if(!allow){
   setBusy(true);setError('');
   try{
    const {data:{session}}=await getSupabaseBrowser().auth.getSession();if(!session)throw new Error('Session expired. Please sign in again.');
    const response=await fetch('https://tpkirrvhojtukzldalvj.supabase.co/functions/v1/pocu-id-oidc/authorize',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+session.access_token},body:JSON.stringify({action:'deny',client_id:clientId,redirect_uri:redirectUri,state})});
    const result=await response.json();if(!response.ok)throw new Error(result.error||'Could not cancel authorization.');
    const denied=new URL(result.redirect_to);const expected=new URL(redirectUri);if(denied.origin!==expected.origin||denied.pathname!==expected.pathname)throw new Error('Invalid redirect URL.');
    window.location.href=denied.toString();
   }catch(e){setError(e instanceof Error?e.message:'Could not cancel authorization.');setBusy(false);}
   return;
  }
  if(!user||!redirectUri||!clientId){setError('Не удалось проверить запрос приложения.');return;}
  let target:URL;try{target=new URL(redirectUri);}catch{setError('Некорректный адрес возврата приложения.');return;}
  if(target.protocol!=='https:'&&target.hostname!=='localhost'){setError('Разрешены только HTTPS-адреса возврата.');return;}
  if(!challenge||method!=='S256'){setError('Приложение должно использовать PKCE S256.');return;}
  setBusy(true);setError('');
  try{
   const {data:{session}}=await getSupabaseBrowser().auth.getSession();if(!session){const next=window.location.pathname+window.location.search;window.location.href='/pocu-id/login/?next='+encodeURIComponent(next);return;}
   const response=await fetch('https://tpkirrvhojtukzldalvj.supabase.co/functions/v1/pocu-id-oidc/authorize',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+session.access_token},body:JSON.stringify({client_id:clientId,redirect_uri:redirectUri,state,scope,code_challenge:challenge,code_challenge_method:method,nonce})});
   const result=await response.json();if(!response.ok)throw new Error(result.error_description||result.error||'Не удалось выдать разрешение.');
   const approved=new URL(result.redirect_to);if(approved.origin!==target.origin||approved.pathname!==target.pathname)throw new Error('Сервер вернул неожиданный адрес возврата.');
   window.location.href=approved.toString();
  }catch(e){setError(e instanceof Error?e.message:'Ошибка авторизации.');setBusy(false);}
 }
 return <main className="min-h-dvh flex items-center justify-center px-4 py-10"><div className="glass-card w-full max-w-lg"><div className="mb-2 text-[10px] font-semibold uppercase tracking-[.18em] text-[var(--color-pocu-muted)]">Pocu ID</div><h1 className="text-2xl font-semibold">Подключение приложения</h1><p className="my-4 text-sm text-[var(--color-pocu-muted)]">Приложение запрашивает доступ к вашему аккаунту.</p><div className="space-y-3 rounded-xl border border-white/[0.07] p-4 text-sm"><div>Идентификатор приложения: <b>{clientId||'не указан'}</b></div><div>Адрес возврата: <span className="break-all">{redirectUri||'не указан'}</span></div><div>Разрешения: {scope}</div></div>{user&&<p className="mt-4 text-xs text-[var(--color-pocu-muted)]">Вы вошли как {user.email}</p>}{error&&<p className="my-4 text-sm text-red-300">{error}</p>}<div className="mt-6 flex gap-3"><button onClick={()=>decide(true)} disabled={busy||!user} className="btn-primary">{busy?'Подключаем…':'Разрешить'}</button><button onClick={()=>decide(false)} disabled={busy} className="rounded-xl border border-white/[0.1] px-4 text-sm">Отмена</button></div></div></main>;
}
export default function ConsentPage(){return <Suspense fallback={<div className="min-h-dvh flex items-center justify-center">Загрузка…</div>}><ConsentContent/></Suspense>;}
