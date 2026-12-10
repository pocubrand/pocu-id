'use client';
import {useEffect} from 'react';
import {useRouter} from 'next/navigation';
import {AuthCard} from '@/features/auth/AuthCard';
import {getSupabaseBrowser} from '@/lib/supabase-browser';
export default function LoginPage(){
 const router=useRouter();
 useEffect(()=>{
  let active=true;
  const supabase=getSupabaseBrowser();
  const url=new URL(window.location.href);
  const code=url.searchParams.get('code');
  if(code){
   supabase.auth.exchangeCodeForSession(code).then(({error})=>{
    if(!active)return;
    if(error)console.error('Pocu ID auth callback failed',error.message);
    window.history.replaceState({},document.title,window.location.pathname);
    if(!error)router.replace('/dashboard');
   });
  }else if(url.hash.includes('access_token=')||url.hash.includes('refresh_token=')){
   supabase.auth.getSession().then(({data,error})=>{
    if(!active)return;
    if(error)console.error('Pocu ID auth callback failed',error.message);
    window.history.replaceState({},document.title,window.location.pathname);
    if(data.session)router.replace('/dashboard');
   });
  }
  return()=>{active=false;};
 },[router]);
 return <AuthCard/>;
}
