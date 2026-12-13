-- Store a deduplication key so retries cannot create duplicate security notices.
alter table public.pocu_id_notifications
  add column if not exists dedupe_key text;

create unique index if not exists pocu_id_notifications_user_dedupe_uq
  on public.pocu_id_notifications (user_id, dedupe_key);
