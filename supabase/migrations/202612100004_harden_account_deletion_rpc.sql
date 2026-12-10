create or replace function public.pocu_id_request_account_deletion()
returns void
language plpgsql
security invoker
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
