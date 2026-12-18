-- Make the irreversible cross-service deletion phase explicit and atomic.
create or replace function public.pocu_id_start_deletion_processing(p_request_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  request_row public.pocu_id_deletion_requests%rowtype;
begin
  select *
    into request_row
  from public.pocu_id_deletion_requests
  where id = p_request_id
  for update;

  if not found then
    return false;
  end if;

  if request_row.status = 'processing' then
    return true;
  end if;

  if request_row.status <> 'reviewing' then
    return false;
  end if;

  update public.pocu_id_deletion_requests
  set status = 'processing',
      updated_at = now()
  where id = p_request_id;

  return true;
end;
$function$;

revoke all on function public.pocu_id_start_deletion_processing(uuid) from public;
revoke all on function public.pocu_id_start_deletion_processing(uuid) from anon, authenticated;
grant execute on function public.pocu_id_start_deletion_processing(uuid) to service_role;

create or replace function public.pocu_id_cancel_account_deletion(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  request_row public.pocu_id_deletion_requests%rowtype;
begin
  select *
    into request_row
  from public.pocu_id_deletion_requests
  where user_id = p_user_id
    and status in ('requested', 'reviewing')
  order by requested_at desc
  limit 1
  for update;

  if not found then
    return false;
  end if;

  -- Backstop for requests created before the processing-state guard was deployed.
  if exists (
    select 1
    from public.pocu_id_admin_audit_log
    where target_user_id = p_user_id
      and action in ('pocu_music_account_deleted', 'deletion_cleanup_prepared')
      and metadata ->> 'request_id' = request_row.id::text
  ) then
    return false;
  end if;

  update public.pocu_id_deletion_requests
  set status = 'cancelled',
      updated_at = now()
  where id = request_row.id;

  update public.pocu_id_user_settings
  set delete_requested_at = null
  where user_id = p_user_id;

  insert into public.pocu_id_admin_audit_log(actor_user_id, target_user_id, action, metadata)
  values (
    p_user_id,
    p_user_id,
    'deletion_request_cancelled_by_user',
    jsonb_build_object('request_id', request_row.id)
  );

  return true;
end;
$function$;

revoke all on function public.pocu_id_cancel_account_deletion(uuid) from public;
revoke all on function public.pocu_id_cancel_account_deletion(uuid) from anon;
grant execute on function public.pocu_id_cancel_account_deletion(uuid) to authenticated, service_role;
