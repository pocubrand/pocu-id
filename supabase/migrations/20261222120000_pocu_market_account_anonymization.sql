-- Pocu ID account deletion: preserve Market order history while anonymizing customer data.
create table if not exists market.deleted_customer_subjects (
  pocu_subject text primary key,
  deletion_request_id uuid not null unique,
  deleted_at timestamptz not null default now()
);
alter table market.deleted_customer_subjects enable row level security;
revoke all on market.deleted_customer_subjects from public, anon, authenticated;
grant select, insert on market.deleted_customer_subjects to service_role;

create or replace function public.pocu_id_market_begin_deletion(
  p_pocu_subject text,
  p_request_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, market
as $$
begin
  if auth.role() <> 'service_role' then
    raise exception using errcode = '42501', message = 'SERVICE_ROLE_REQUIRED';
  end if;
  if p_pocu_subject is null or length(btrim(p_pocu_subject)) = 0 or p_request_id is null then
    raise exception using errcode = '22023', message = 'INVALID_DELETION_INPUT';
  end if;
  perform 1 from public.pocu_id_deletion_requests r
  where r.id = p_request_id and r.user_id::text = p_pocu_subject and r.status = 'processing'
  for update;
  if not found then
    raise exception using errcode = '42501', message = 'DELETION_REQUEST_NOT_PROCESSING';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_pocu_subject, 0));
  if exists (select 1 from market.deleted_customer_subjects d where d.pocu_subject = p_pocu_subject and d.deletion_request_id <> p_request_id) then
    raise exception using errcode = '23505', message = 'SUBJECT_ALREADY_ANONYMIZED';
  end if;
  insert into market.deleted_customer_subjects(pocu_subject, deletion_request_id)
  values (p_pocu_subject, p_request_id)
  on conflict (pocu_subject) do nothing;
  update market.admin_roles
  set pocu_subject = 'deleted:' || p_request_id::text,
      granted_by_subject = case when granted_by_subject = p_pocu_subject then null else granted_by_subject end,
      revoked_at = coalesce(revoked_at, now())
  where pocu_subject = p_pocu_subject or granted_by_subject = p_pocu_subject;
  return jsonb_build_object('started', true);
end;
$$;

create or replace function public.pocu_id_market_deletion_files(
  p_pocu_subject text,
  p_request_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, market
as $$
begin
  if auth.role() <> 'service_role' then
    raise exception using errcode = '42501', message = 'SERVICE_ROLE_REQUIRED';
  end if;
  if p_pocu_subject is null or length(btrim(p_pocu_subject)) = 0 or p_request_id is null then
    raise exception using errcode = '22023', message = 'INVALID_DELETION_INPUT';
  end if;
  if not exists (
    select 1 from public.pocu_id_deletion_requests r
    where r.id = p_request_id and r.user_id::text = p_pocu_subject and r.status = 'processing'
  ) then
    raise exception using errcode = '42501', message = 'DELETION_REQUEST_NOT_PROCESSING';
  end if;
  if not exists (
    select 1 from market.deleted_customer_subjects d
    where d.pocu_subject = p_pocu_subject and d.deletion_request_id = p_request_id
  ) then
    raise exception using errcode = '42501', message = 'MARKET_DELETION_NOT_STARTED';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('bucketId', f.bucket_id, 'objectPath', f.object_path))
    from market.order_files f
    join market.orders o on o.id = f.order_id
    join market.customers c on c.id = o.customer_id
    where c.pocu_subject = p_pocu_subject
  ), '[]'::jsonb);
end;
$$;

create or replace function public.pocu_id_anonymize_market_customer(
  p_pocu_subject text,
  p_request_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, market
as $$
declare
  v_customer_id uuid;
  v_order_count integer := 0;
  v_message_count integer := 0;
  v_file_count integer := 0;
  v_notification_count integer := 0;
  v_field_count integer := 0;
  v_deleted_subject text;
begin
  if auth.role() <> 'service_role' then
    raise exception using errcode = '42501', message = 'SERVICE_ROLE_REQUIRED';
  end if;
  if p_pocu_subject is null or length(btrim(p_pocu_subject)) = 0 or p_request_id is null then
    raise exception using errcode = '22023', message = 'INVALID_DELETION_INPUT';
  end if;

  perform 1 from public.pocu_id_deletion_requests r
  where r.id = p_request_id and r.user_id::text = p_pocu_subject and r.status = 'processing'
  for update;
  if not found then
    raise exception using errcode = '42501', message = 'DELETION_REQUEST_NOT_PROCESSING';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_pocu_subject, 0));
  if exists (select 1 from market.deleted_customer_subjects d where d.pocu_subject = p_pocu_subject and d.deletion_request_id <> p_request_id) then
    raise exception using errcode = '23505', message = 'SUBJECT_ALREADY_ANONYMIZED';
  end if;

  select c.id into v_customer_id
  from market.customers c
  where c.pocu_subject = p_pocu_subject
  for update;

  v_deleted_subject := 'deleted:' || p_request_id::text;

  insert into market.deleted_customer_subjects(pocu_subject, deletion_request_id)
  values (p_pocu_subject, p_request_id)
  on conflict (pocu_subject) do nothing;

  update market.account_deletion_requests
  set pocu_subject = v_deleted_subject,
      processed_by_subject = case when processed_by_subject = p_pocu_subject then null else processed_by_subject end,
      reason = null,
      metadata = '{}'::jsonb,
      updated_at = now()
  where pocu_subject = p_pocu_subject;

  update market.admin_roles
  set pocu_subject = v_deleted_subject,
      granted_by_subject = case when granted_by_subject = p_pocu_subject then null else granted_by_subject end,
      revoked_at = coalesce(revoked_at, now())
  where pocu_subject = p_pocu_subject or granted_by_subject = p_pocu_subject;

  update market.audit_log
  set actor_subject = null,
      entity_id = case when entity_id = p_pocu_subject then null else entity_id end,
      metadata = '{}'::jsonb
  where actor_subject = p_pocu_subject
     or entity_id = p_pocu_subject
     or (entity_type = 'customer' and v_customer_id is not null and entity_id = v_customer_id::text);

  if v_customer_id is null then
    return jsonb_build_object('anonymized', true, 'customerFound', false, 'ordersPreserved', 0);
  end if;

  select count(*)::integer into v_order_count
  from market.orders o where o.customer_id = v_customer_id;

  update market.orders
  set customer_note = null, internal_note = null,
      assigned_admin_subject = case when assigned_admin_subject = p_pocu_subject then null else assigned_admin_subject end,
      updated_at = now()
  where customer_id = v_customer_id;

  update market.order_field_values v
  set value = to_jsonb('[removed]'::text)
  from market.orders o
  where o.id = v.order_id and o.customer_id = v_customer_id;
  get diagnostics v_field_count = row_count;

  update market.order_messages m
  set sender_subject = case when m.sender_subject = p_pocu_subject then 'deleted-user' else m.sender_subject end,
      body = '[Переписка удалена при удалении аккаунта]'
  from market.orders o
  where o.id = m.order_id and o.customer_id = v_customer_id;
  get diagnostics v_message_count = row_count;

  update market.order_events e
  set actor_subject = null,
      message = '[Данные автора удалены]',
      metadata = '{}'::jsonb
  from market.orders o
  where o.id = e.order_id and o.customer_id = v_customer_id;

  select count(*)::integer into v_file_count
  from market.order_files f
  join market.orders o on o.id = f.order_id
  where o.customer_id = v_customer_id;

  delete from market.order_files f
  using market.orders o
  where o.id = f.order_id and o.customer_id = v_customer_id;

  delete from market.notifications where customer_id = v_customer_id;
  get diagnostics v_notification_count = row_count;

  update market.customers
  set pocu_subject = v_deleted_subject,
      email = null,
      username = null,
      display_name = null,
      avatar_url = null,
      last_seen_at = null,
      updated_at = now()
  where id = v_customer_id;

  return jsonb_build_object(
    'anonymized', true,
    'customerFound', true,
    'ordersPreserved', v_order_count,
    'fieldValuesAnonymized', v_field_count,
    'messagesAnonymized', v_message_count,
    'filesRemoved', v_file_count,
    'notificationsRemoved', v_notification_count
  );
end;
$$;

revoke all on function public.pocu_id_market_begin_deletion(text, uuid) from public, anon, authenticated;
revoke all on function public.pocu_id_market_deletion_files(text, uuid) from public, anon, authenticated;
revoke all on function public.pocu_id_anonymize_market_customer(text, uuid) from public, anon, authenticated;
grant execute on function public.pocu_id_market_begin_deletion(text, uuid) to service_role;
grant execute on function public.pocu_id_market_deletion_files(text, uuid) to service_role;
grant execute on function public.pocu_id_anonymize_market_customer(text, uuid) to service_role;

create or replace function public.market_sync_customer_v1(
  p_pocu_subject text,
  p_email text default null,
  p_username text default null,
  p_display_name text default null,
  p_avatar_url text default null
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, market
as $function$
declare v_id uuid;
begin
  if p_pocu_subject is null or length(trim(p_pocu_subject)) = 0 then
    raise exception 'invalid subject' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_pocu_subject, 0));
  if exists (select 1 from market.deleted_customer_subjects d where d.pocu_subject = p_pocu_subject) then
    raise exception using errcode = '42501', message = 'ACCOUNT_DELETION_IN_PROGRESS';
  end if;
  insert into market.customers(pocu_subject,email,username,display_name,avatar_url,last_seen_at)
  values(p_pocu_subject,p_email,p_username,p_display_name,p_avatar_url,now())
  on conflict(pocu_subject) do update set
    email=excluded.email, username=excluded.username,
    display_name=excluded.display_name, avatar_url=excluded.avatar_url,
    last_seen_at=now()
  returning id into v_id;
  return v_id;
end;
$function$;
