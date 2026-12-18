create or replace function private.pocu_id_mfa_satisfied()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    or not exists (
      select 1
      from auth.mfa_factors
      where user_id = auth.uid()
        and status = 'verified'
    );
$$;

revoke all on function private.pocu_id_mfa_satisfied() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.pocu_id_mfa_satisfied() to authenticated;

alter policy pocu_id_profile_read_own on public.pocu_id_profiles
  using (id = (select auth.uid()) and private.pocu_id_mfa_satisfied());
alter policy pocu_id_profile_update_own on public.pocu_id_profiles
  using (id = (select auth.uid()) and private.pocu_id_mfa_satisfied())
  with check (id = (select auth.uid()) and private.pocu_id_mfa_satisfied());
alter policy pocu_id_settings_insert_own on public.pocu_id_user_settings
  with check (user_id = (select auth.uid()) and private.pocu_id_mfa_satisfied());
alter policy pocu_id_settings_read_own on public.pocu_id_user_settings
  using (user_id = (select auth.uid()) and private.pocu_id_mfa_satisfied());
alter policy pocu_id_settings_update_own on public.pocu_id_user_settings
  using (user_id = (select auth.uid()) and private.pocu_id_mfa_satisfied())
  with check (user_id = (select auth.uid()) and private.pocu_id_mfa_satisfied());
alter policy pocu_id_notifications_read_own on public.pocu_id_notifications
  using (user_id = (select auth.uid()) and private.pocu_id_mfa_satisfied());
alter policy pocu_id_notifications_update_own on public.pocu_id_notifications
  using (user_id = (select auth.uid()) and private.pocu_id_mfa_satisfied())
  with check (user_id = (select auth.uid()) and private.pocu_id_mfa_satisfied());
alter policy pocu_id_apps_read_own on public.pocu_id_connected_apps
  using (user_id = (select auth.uid()) and private.pocu_id_mfa_satisfied());
alter policy pocu_id_apps_revoke_own on public.pocu_id_connected_apps
  using (user_id = (select auth.uid()) and private.pocu_id_mfa_satisfied());

drop function public.pocu_id_mfa_satisfied();