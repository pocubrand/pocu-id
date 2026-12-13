create or replace function public.pocu_id_sync_deletion_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  created_request_id uuid;
begin
  if new.delete_requested_at is not null then
    insert into public.pocu_id_deletion_requests(user_id, requested_at)
    values (new.user_id, new.delete_requested_at)
    on conflict do nothing
    returning id into created_request_id;

    if created_request_id is not null then
      insert into public.pocu_id_admin_audit_log(
        actor_user_id, target_user_id, action, metadata
      )
      values (
        new.user_id, new.user_id, 'deletion_request_created',
        jsonb_build_object('request_id', created_request_id)
      );
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.pocu_id_sync_deletion_request() from public, anon, authenticated;