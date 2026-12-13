create or replace function public.pocu_id_admin_update_deletion_status(
  p_request_id uuid,
  p_actor_user_id uuid,
  p_status text
)
returns table(request_id uuid, new_status text, changed_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_request public.pocu_id_deletion_requests%rowtype;
  allowed boolean := false;
  stamp timestamptz := now();
begin
  if p_status not in ('reviewing','processing','awaiting_pocu_music','failed','cancelled') then
    raise exception 'Unsupported deletion status' using errcode = '22023';
  end if;
  select * into current_request
  from public.pocu_id_deletion_requests where id = p_request_id for update;
  if not found then raise exception 'Deletion request not found' using errcode = 'P0002'; end if;
  allowed := case current_request.status
    when 'requested' then p_status in ('reviewing','cancelled')
    when 'reviewing' then p_status in ('processing','awaiting_pocu_music','failed','cancelled')
    when 'processing' then p_status in ('awaiting_pocu_music','failed')
    when 'awaiting_pocu_music' then p_status in ('processing','failed')
    when 'failed' then p_status in ('reviewing','processing')
    else false
  end;
  if not allowed then raise exception 'Invalid deletion status transition' using errcode = '22023'; end if;
  update public.pocu_id_deletion_requests
  set status = p_status, updated_at = stamp, updated_by = p_actor_user_id
  where id = p_request_id;
  if p_status = 'cancelled' and current_request.user_id is not null then
    update public.pocu_id_user_settings
    set delete_requested_at = null
    where user_id = current_request.user_id;
  end if;
  insert into public.pocu_id_admin_audit_log(actor_user_id,target_user_id,action,metadata,created_at)
  values (
    p_actor_user_id, current_request.user_id, 'deletion_status_changed',
    jsonb_build_object('request_id',p_request_id,'from',current_request.status,'to',p_status), stamp
  );
  return query select p_request_id,p_status,stamp;
end;
$$;
revoke all on function public.pocu_id_admin_update_deletion_status(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.pocu_id_admin_update_deletion_status(uuid, uuid, text) to service_role;
