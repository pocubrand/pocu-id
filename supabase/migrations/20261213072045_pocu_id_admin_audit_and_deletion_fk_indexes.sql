create index if not exists pocu_id_admin_audit_actor_idx on public.pocu_id_admin_audit_log(actor_user_id, created_at desc);
create index if not exists pocu_id_admin_audit_target_idx on public.pocu_id_admin_audit_log(target_user_id, created_at desc);
create index if not exists pocu_id_deletion_requests_updated_by_idx on public.pocu_id_deletion_requests(updated_by);