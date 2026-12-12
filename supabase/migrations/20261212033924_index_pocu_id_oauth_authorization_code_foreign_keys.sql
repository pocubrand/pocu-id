-- Cover both foreign keys on authorization codes to keep parent-row checks and
-- client/user scoped lookups efficient as the OAuth flow grows.
create index if not exists pocu_id_auth_codes_client_id_idx
  on public.pocu_id_authorization_codes (client_id);

create index if not exists pocu_id_auth_codes_user_id_idx
  on public.pocu_id_authorization_codes (user_id);
