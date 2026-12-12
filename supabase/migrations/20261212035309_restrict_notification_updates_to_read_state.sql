-- Authenticated users may mark their own notifications as read, but must not
-- be able to rewrite notification content, timestamps, identifiers, or owner.
revoke update on table public.pocu_id_notifications from authenticated;
grant update (read_at) on table public.pocu_id_notifications to authenticated;
