-- Persist the point of no return and block cancellation through admin status transitions.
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

  if request_row.status not in ('reviewing', 'processing') then
    return false;
  end if;

  if request_row.status = 'reviewing' then
    update public.pocu_id_deletion_requests
    set status = 'processing',
        updated_at = now()
    where id = p_request_id;
  end if;

  if not exists (
    select 1
    from public.pocu_id_admin_audit_log
    where target_user_id = request_row.user_id
      and action = 'deletion_processing_started'
      and metadata ->> 'request_id' = p_request_id::text
  ) then
    insert into public.pocu_id_admin_audit_log(
      actor_user_id, target_user_id, action, metadata
    ) values (
      null,
      request_row.user_id,
      'deletion_processing_started',
      jsonb_build_object('request_id', p_request_id)
    );
  end if;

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

  if exists (
    select 1
    from public.pocu_id_admin_audit_log
    where target_user_id = p_user_id
      and action in (
        'deletion_processing_started',
        'pocu_music_account_deleted',
        'deletion_cleanup_prepared'
      )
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

create or replace function public.pocu_id_admin_update_deletion_status(
  p_request_id uuid,
  p_actor_user_id uuid,
  p_status text
)
returns table(request_id uuid, new_status text, changed_at timestamptz)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  current_request public.pocu_id_deletion_requests%rowtype;
  allowed boolean := false;
  stamp timestamptz := now();
begin
  if p_status not in ('reviewing','processing','awaiting_pocu_music','failed','cancelled') then
    raise exception 'Unsupported deletion status' using errcode = '22023';
  end if;

  select *
    into current_request
  from public.pocu_id_deletion_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Deletion request not found' using errcode = 'P0002';
  end if;

  if p_status = 'cancelled' and exists (
    select 1
    from public.pocu_id_admin_audit_log
    where target_user_id = current_request.user_id
      and action in (
        'deletion_processing_started',
        'pocu_music_account_deleted',
        'deletion_cleanup_prepared'
      )
      and metadata ->> 'request_id' = p_request_id::text
  ) then
    raise exception 'Deletion cannot be cancelled after processing has started' using errcode = '22023';
  end if;

  allowed := case current_request.status
    when 'requested' then p_status in ('reviewing','cancelled')
    when 'reviewing' then p_status in ('processing','awaiting_pocu_music','failed','cancelled')
    when 'processing' then p_status in ('awaiting_pocu_music','failed')
    when 'awaiting_pocu_music' then p_status in ('processing','failed')
    when 'failed' then p_status in ('reviewing','processing')
    else false
  end;

  if not allowed then
    raise exception 'Invalid deletion status transition' using errcode = '22023';
  end if;

  update public.pocu_id_deletion_requests
  set status = p_status,
      updated_at = stamp,
      updated_by = p_actor_user_id
  where id = p_request_id;

  if p_status = 'cancelled' and current_request.user_id is not null then
    update public.pocu_id_user_settings
    set delete_requested_at = null
    where user_id = current_request.user_id;
  end if;

  insert into public.pocu_id_admin_audit_log(
    actor_user_id, target_user_id, action, metadata, created_at
  ) values (
    p_actor_user_id,
    current_request.user_id,
    'deletion_status_changed',
    jsonb_build_object('request_id', p_request_id, 'from', current_request.status, 'to', p_status),
    stamp
  );

  return query select p_request_id, p_status, stamp;
end;
$function$;
