alter table public.pocu_id_profiles add column if not exists email text;

create or replace function public.pocu_id_create_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  candidate text;
begin
  candidate := lower(regexp_replace(
    coalesce(nullif(new.raw_user_meta_data->>'username', ''), 'user-' || substr(new.id::text, 1, 8)),
    '[^a-z0-9_]', '', 'g'
  ));
  if length(candidate) < 3 or length(candidate) > 30 then
    candidate := 'user-' || substr(new.id::text, 1, 8);
  end if;

  begin
    insert into public.pocu_id_profiles(id, username, display_name, email, email_verified)
    values (new.id, candidate, nullif(btrim(new.raw_user_meta_data->>'display_name'), ''), new.email, (new.email_confirmed_at is not null))
    on conflict (id) do nothing;
  exception when unique_violation then
    insert into public.pocu_id_profiles(id, username, display_name, email, email_verified)
    values (new.id, 'user-' || substr(new.id::text, 1, 12), nullif(btrim(new.raw_user_meta_data->>'display_name'), ''), new.email, (new.email_confirmed_at is not null))
    on conflict (id) do nothing;
  end;

  insert into public.pocu_id_user_settings(user_id)
  values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

revoke all on function public.pocu_id_create_profile() from public, anon, authenticated;
drop trigger if exists pocu_id_auth_user_created on auth.users;
create trigger pocu_id_auth_user_created after insert on auth.users
for each row execute function public.pocu_id_create_profile();

create or replace function public.pocu_id_request_account_deletion()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  update public.pocu_id_user_settings
    set delete_requested_at = coalesce(delete_requested_at, now())
    where user_id = auth.uid();
  if not found then
    insert into public.pocu_id_user_settings(user_id, delete_requested_at)
      values (auth.uid(), now())
      on conflict (user_id) do update
      set delete_requested_at = coalesce(public.pocu_id_user_settings.delete_requested_at, excluded.delete_requested_at);
  end if;
end;
$$;
revoke all on function public.pocu_id_request_account_deletion() from public, anon;
grant execute on function public.pocu_id_request_account_deletion() to authenticated;