-- Secure, server-only bridge to Supabase Auth sessions for Pocu ID.
-- The browser never receives direct access to auth.sessions.
drop function if exists public.pocu_id_security_list_auth_sessions(uuid);

create function public.pocu_id_security_list_auth_sessions(p_user_id uuid)
returns table (
  id uuid,
  created_at timestamptz,
  updated_at timestamptz,
  user_agent text,
  ip_address text,
  refreshed_at timestamp without time zone
)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if coalesce(
    current_setting('request.jwt.claim.role', true),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
  ) is distinct from 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return query
    select s.id, s.created_at, s.updated_at, s.user_agent,
           s.ip::text, s.refreshed_at
    from auth.sessions as s
    where s.user_id = p_user_id
    order by s.updated_at desc;
end;
$function$;

revoke all on function public.pocu_id_security_list_auth_sessions(uuid) from public, anon, authenticated;
grant execute on function public.pocu_id_security_list_auth_sessions(uuid) to service_role;

alter table public.pocu_id_login_history
  add column if not exists auth_session_id uuid;

create unique index if not exists pocu_id_login_history_auth_session_uq
  on public.pocu_id_login_history(auth_session_id);