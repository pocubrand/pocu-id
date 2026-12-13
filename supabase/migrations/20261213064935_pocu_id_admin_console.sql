create table if not exists public.pocu_id_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  status text not null default 'requested'
    check (status in ('requested','reviewing','processing','awaiting_pocu_music','failed','cancelled','completed')),
  requested_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  completed_at timestamptz,
  failure_code text
);

create unique index if not exists pocu_id_deletion_requests_one_open_per_user
  on public.pocu_id_deletion_requests(user_id)
  where user_id is not null and status not in ('completed','cancelled');
create index if not exists pocu_id_deletion_requests_status_requested
  on public.pocu_id_deletion_requests(status, requested_at desc);

create table if not exists public.pocu_id_admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id) on delete set null,
  target_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists pocu_id_admin_audit_log_created_at
  on public.pocu_id_admin_audit_log(created_at desc);

alter table public.pocu_id_deletion_requests enable row level security;
alter table public.pocu_id_admin_audit_log enable row level security;
revoke all on public.pocu_id_deletion_requests from public, anon, authenticated;
revoke all on public.pocu_id_admin_audit_log from public, anon, authenticated;
grant all on public.pocu_id_deletion_requests to service_role;
grant all on public.pocu_id_admin_audit_log to service_role;

create or replace function public.pocu_id_sync_deletion_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.delete_requested_at is not null then
    insert into public.pocu_id_deletion_requests(user_id, requested_at)
    values (new.user_id, new.delete_requested_at)
    on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.pocu_id_sync_deletion_request() from public, anon, authenticated;

drop trigger if exists pocu_id_sync_deletion_request on public.pocu_id_user_settings;
create trigger pocu_id_sync_deletion_request
after insert or update of delete_requested_at on public.pocu_id_user_settings
for each row execute function public.pocu_id_sync_deletion_request();

insert into public.pocu_id_deletion_requests(user_id, requested_at)
select user_id, delete_requested_at
from public.pocu_id_user_settings
where delete_requested_at is not null
on conflict do nothing;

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
  from public.pocu_id_deletion_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Deletion request not found' using errcode = 'P0002';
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
  set status = p_status, updated_at = stamp, updated_by = p_actor_user_id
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
$$;
revoke all on function public.pocu_id_admin_update_deletion_status(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.pocu_id_admin_update_deletion_status(uuid, uuid, text) to service_role;
