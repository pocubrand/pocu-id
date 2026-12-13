create or replace function public.pocu_id_cancel_account_deletion(p_user_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare request_row public.pocu_id_deletion_requests%rowtype;
begin
 select * into request_row from public.pocu_id_deletion_requests
 where user_id=p_user_id and status in ('requested','reviewing')
 order by requested_at desc limit 1 for update;
 if not found then return false; end if;
 update public.pocu_id_deletion_requests set status='cancelled',updated_at=now() where id=request_row.id;
 update public.pocu_id_user_settings set delete_requested_at=null where user_id=p_user_id;
 insert into public.pocu_id_admin_audit_log(actor_user_id,target_user_id,action,metadata)
 values(p_user_id,p_user_id,'deletion_request_cancelled_by_user',jsonb_build_object('request_id',request_row.id));
 return true;
end;
$$;
revoke all on function public.pocu_id_cancel_account_deletion(uuid) from public,anon,authenticated;
grant execute on function public.pocu_id_cancel_account_deletion(uuid) to service_role;
