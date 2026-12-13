alter table public.pocu_id_deletion_requests
  add column if not exists execution_started_at timestamptz,
  add column if not exists execution_actor_id uuid,
  add column if not exists execution_target_user_id uuid;

create index if not exists pocu_id_deletion_requests_execution_lease
  on public.pocu_id_deletion_requests(execution_started_at)
  where status = 'processing' and execution_started_at is not null;

create or replace function public.pocu_id_claim_deletion_execution(
  p_request_id uuid,
  p_actor_user_id uuid
)
returns table(target_user_id uuid, claimed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_request public.pocu_id_deletion_requests%rowtype;
  stamp timestamptz := now();
begin
  select * into current_request
  from public.pocu_id_deletion_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Deletion request not found' using errcode = 'P0002';
  end if;
  if current_request.status <> 'processing' then
    raise exception 'Deletion request must be processing' using errcode = '22023';
  end if;
  if current_request.user_id is null then
    if current_request.execution_target_user_id is not null then
      return query select current_request.execution_target_user_id, false;
      return;
    end if;
    raise exception 'Deletion target is missing' using errcode = '22023';
  end if;
  if current_request.user_id = p_actor_user_id then
    raise exception 'Administrator cannot delete own account' using errcode = '42501';
  end if;
  if current_request.execution_started_at is not null
     and current_request.execution_started_at > stamp - interval '10 minutes' then
    return query select current_request.user_id, false;
    return;
  end if;

  update public.pocu_id_deletion_requests
  set execution_started_at = stamp,
      execution_actor_id = p_actor_user_id,
      execution_target_user_id = current_request.user_id,
      updated_at = stamp,
      updated_by = p_actor_user_id
  where id = p_request_id;

  insert into public.pocu_id_admin_audit_log(
    actor_user_id, target_user_id, action, metadata, created_at
  ) values (
    p_actor_user_id, current_request.user_id, 'deletion_execution_started',
    jsonb_build_object(
      'request_id', p_request_id,
      'target_user_id', current_request.user_id,
      'lease_started_at', stamp
    ), stamp
  );

  return query select current_request.user_id, true;
end;
$$;

create or replace function public.pocu_id_release_deletion_execution(
  p_request_id uuid,
  p_actor_user_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed integer;
begin
  update public.pocu_id_deletion_requests
  set execution_started_at = null,
      execution_actor_id = null,
      updated_at = now()
  where id = p_request_id
    and status = 'processing'
    and user_id is not null
    and execution_actor_id = p_actor_user_id;
  get diagnostics changed = row_count;
  return changed = 1;
end;
$$;

create or replace function public.pocu_id_complete_deletion_request(
  p_request_id uuid,
  p_actor_user_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_request public.pocu_id_deletion_requests%rowtype;
  stamp timestamptz := now();
begin
  select * into current_request
  from public.pocu_id_deletion_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Deletion request not found' using errcode = 'P0002';
  end if;
  if current_request.status = 'completed' then
    return true;
  end if;
  if current_request.status <> 'processing'
     or current_request.user_id is not null
     or current_request.execution_target_user_id is null then
    raise exception 'Account deletion has not been confirmed' using errcode = '22023';
  end if;
  if exists (
    select 1 from auth.users
    where id = current_request.execution_target_user_id
  ) then
    raise exception 'Auth account still exists' using errcode = '22023';
  end if;

  update public.pocu_id_deletion_requests
  set status = 'completed',
      completed_at = stamp,
      updated_at = stamp,
      updated_by = p_actor_user_id,
      failure_code = null,
      execution_started_at = null,
      execution_actor_id = null
  where id = p_request_id;

  insert into public.pocu_id_admin_audit_log(
    actor_user_id, target_user_id, action, metadata, created_at
  ) values (
    p_actor_user_id, null, 'account_deleted',
    jsonb_build_object(
      'request_id', p_request_id,
      'target_user_id', current_request.execution_target_user_id,
      'completed_at', stamp
    ), stamp
  );

  return true;
end;
$$;

revoke all on function public.pocu_id_claim_deletion_execution(uuid, uuid) from public, anon, authenticated;
revoke all on function public.pocu_id_release_deletion_execution(uuid, uuid) from public, anon, authenticated;
revoke all on function public.pocu_id_complete_deletion_request(uuid, uuid) from public, anon, authenticated;
grant execute on function public.pocu_id_claim_deletion_execution(uuid, uuid) to service_role;
grant execute on function public.pocu_id_release_deletion_execution(uuid, uuid) to service_role;
grant execute on function public.pocu_id_complete_deletion_request(uuid, uuid) to service_role;
