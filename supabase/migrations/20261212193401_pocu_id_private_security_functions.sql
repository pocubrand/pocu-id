-- Keep privileged Auth table access inside a non-exposed schema.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create or replace function private.pocu_id_security_list_auth_sessions(p_user_id uuid)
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

revoke all on function private.pocu_id_security_list_auth_sessions(uuid)
  from public, anon, authenticated;
grant execute on function private.pocu_id_security_list_auth_sessions(uuid)
  to service_role;

create or replace function public.pocu_id_security_list_auth_sessions(p_user_id uuid)
returns table (
  id uuid,
  created_at timestamptz,
  updated_at timestamptz,
  user_agent text,
  ip_address text,
  refreshed_at timestamp without time zone
)
language sql
security invoker
set search_path = ''
as $function$
  select * from private.pocu_id_security_list_auth_sessions(p_user_id);
$function$;

revoke all on function public.pocu_id_security_list_auth_sessions(uuid)
  from public, anon, authenticated;
grant execute on function public.pocu_id_security_list_auth_sessions(uuid)
  to service_role;

create or replace function private.pocu_id_security_revoke_auth_session(
  p_user_id uuid,
  p_session_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  affected integer;
begin
  if coalesce(
    current_setting('request.jwt.claim.role', true),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
  ) is distinct from 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  delete from auth.sessions as s
  where s.id = p_session_id
    and s.user_id = p_user_id;

  get diagnostics affected = row_count;
  return affected = 1;
end;
$function$;

revoke all on function private.pocu_id_security_revoke_auth_session(uuid, uuid)
  from public, anon, authenticated;
grant execute on function private.pocu_id_security_revoke_auth_session(uuid, uuid)
  to service_role;

create or replace function public.pocu_id_security_revoke_auth_session(
  p_user_id uuid,
  p_session_id uuid
)
returns boolean
language sql
security invoker
set search_path = ''
as $function$
  select private.pocu_id_security_revoke_auth_session(p_user_id, p_session_id);
$function$;

revoke all on function public.pocu_id_security_revoke_auth_session(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.pocu_id_security_revoke_auth_session(uuid, uuid)
  to service_role;
