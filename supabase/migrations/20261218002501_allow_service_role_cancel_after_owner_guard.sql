-- Allow the trusted admin Edge Function service client while keeping user calls owner-scoped.
create or replace function public.pocu_id_cancel_account_deletion(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  request_row public.pocu_id_deletion_requests%rowtype;
begin
  if p_user_id is null or (
    auth.uid() is distinct from p_user_id
    and coalesce(auth.jwt() ->> 'role', '') <> 'service_role'
  ) then
    raise exception 'Cannot cancel another user account deletion request'
      using errcode = '42501';
  end if;

  select * into request_row
  from public.pocu_id_deletion_requests
  where user_id = p_user_id and status in ('requested','reviewing')
  order by requested_at desc limit 1
  for update;

  if not found then return false; end if;

  if exists (
    select 1 from public.pocu_id_admin_audit_log
    where target_user_id = p_user_id
      and metadata ->> 'request_id' = request_row.id::text
      and (
        action in ('deletion_processing_started','pocu_music_account_deleted','deletion_cleanup_prepared')
        or (action = 'deletion_status_changed' and metadata ->> 'to' in ('processing','awaiting_pocu_music'))
      )
  ) then
    return false;
  end if;

  update public.pocu_id_deletion_requests
  set status = 'cancelled', updated_at = now()
  where id = request_row.id;

  update public.pocu_id_user_settings
  set delete_requested_at = null where user_id = p_user_id;

  insert into public.pocu_id_admin_audit_log(actor_user_id,target_user_id,action,metadata)
  values (p_user_id,p_user_id,'deletion_request_cancelled_by_user',
    jsonb_build_object('request_id',request_row.id));

  return true;
end;
$function$;

revoke all on function public.pocu_id_cancel_account_deletion(uuid) from public;
revoke all on function public.pocu_id_cancel_account_deletion(uuid) from anon;
grant execute on function public.pocu_id_cancel_account_deletion(uuid) to authenticated, service_role;
