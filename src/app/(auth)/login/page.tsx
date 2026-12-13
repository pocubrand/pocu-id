'use client';
import {useEffect, useRef} from 'react';
import {useRouter} from 'next/navigation';
import {AuthCard} from '@/features/auth/AuthCard';
import {getSupabaseBrowser} from '@/lib/supabase-browser';
import {recordPocuIdLogin} from '@/lib/pocu-id-security';
export default function LoginPage(){
 const router=useRouter();
 const recoveryFlow = useRef(false);
 useEffect(()=>{
  let active=true;
  const supabase=getSupabaseBrowser();
  const { data: authListener } = supabase.auth.onAuthStateChange((event)=>{
   if(event==='PASSWORD_RECOVERY') recoveryFlow.current=true;
  });
  const url=new URL(window.location.href);
  const code=url.searchParams.get('code');
  if(code){
   supabase.auth.exchangeCodeForSession(code).then(async ({error})=>{
    if(!active)return;
    if(error){
     console.error('Pocu ID auth callback failed',error.message);
     window.dispatchEvent(new CustomEvent('pocu-auth-callback-error', {
      detail: 'Ссылка восстановления недействительна или истекла. Запросите новую ссылку.',
     }));
    }
    window.history.replaceState({},document.title,window.location.pathname);
    if(!error && !recoveryFlow.current){
     await recordPocuIdLogin();
     const next=url.searchParams.get('next');
     const target=next&&next.startsWith('/pocu-id/oauth/consent/')?next:'/pocu-id/dashboard/';
     window.location.assign(new URL(target,window.location.origin).toString());
    }
   });
  }else if(url.hash.includes('access_token=')||url.hash.includes('refresh_token=')){
   supabase.auth.getSession().then(async ({data,error})=>{
    if(!active)return;
    if(error)console.error('Pocu ID auth callback failed',error.message);
    window.history.replaceState({},document.title,window.location.pathname);
    if(data.session && !url.hash.includes('type=recovery')){await recordPocuIdLogin();const next=url.searchParams.get('next');const target=next&&next.startsWith('/pocu-id/oauth/consent/')?next:'/pocu-id/dashboard/';window.location.assign(new URL(target,window.location.origin).toString());}
   });
  }
  return()=>{active=false;authListener.subscription.unsubscribe();};
 },[router]);
 return <AuthCard/>;
}
