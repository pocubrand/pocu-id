alter table public.pocu_id_authorization_codes
  add column if not exists auth_aal text not null default 'aal1';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.pocu_id_authorization_codes'::regclass
      and conname = 'pocu_id_authorization_codes_auth_aal_check'
  ) then
    alter table public.pocu_id_authorization_codes
      add constraint pocu_id_authorization_codes_auth_aal_check
      check (auth_aal in ('aal1','aal2'));
  end if;
end
$$;