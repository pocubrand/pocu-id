create or replace function public.pocu_id_owned_storage_objects(p_user_id uuid)
returns table(bucket_id text, object_name text)
language sql
security definer
set search_path = ''
as $$
  select o.bucket_id, o.name
  from storage.objects o
  where o.owner_id = p_user_id::text
     or o.owner = p_user_id
  order by o.bucket_id, o.name;
$$;
revoke all on function public.pocu_id_owned_storage_objects(uuid) from public, anon, authenticated;
grant execute on function public.pocu_id_owned_storage_objects(uuid) to service_role;
