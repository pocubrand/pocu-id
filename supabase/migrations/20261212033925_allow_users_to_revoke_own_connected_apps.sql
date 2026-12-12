-- Allow a signed-in user to revoke their own connected app, without granting
-- permission to alter app identity, scopes, or connection metadata.
grant update (revoked_at) on public.pocu_id_connected_apps to authenticated;

create policy pocu_id_apps_revoke_own
  on public.pocu_id_connected_apps
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
