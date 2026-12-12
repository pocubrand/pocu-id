-- Allow the trusted service-role Edge Function to revoke one owned Auth session.
-- Supabase Auth cascades deletion of its refresh-token rows from auth.sessions.
-- Access JWTs remain valid until exp; sensitive endpoints must check session_id.
create or replace function public.pocu_id_security_revoke_auth_session(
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

revoke all on function public.pocu_id_security_revoke_auth_session(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.pocu_id_security_revoke_auth_session(uuid, uuid)
  to service_role;