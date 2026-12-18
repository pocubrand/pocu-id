-- User cancellation is routed through pocu-id-admin, which authenticates the user first.
-- Keep this SECURITY DEFINER RPC callable only by the trusted service-role Edge Function.
revoke all on function public.pocu_id_cancel_account_deletion(uuid) from public;
revoke all on function public.pocu_id_cancel_account_deletion(uuid) from anon, authenticated;
grant execute on function public.pocu_id_cancel_account_deletion(uuid) to service_role;
