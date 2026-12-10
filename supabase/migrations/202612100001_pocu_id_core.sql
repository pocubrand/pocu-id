create extension if not exists pgcrypto;

create table if not exists public.pocu_id_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  display_name text,
  avatar_url text,
  email_verified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists pocu_id_profiles_username_lower_uq on public.pocu_id_profiles (lower(username));

create table if not exists public.pocu_id_oauth_clients (
  id uuid primary key default gen_random_uuid(),
  client_id text not null unique,
  client_secret_hash text,
  name text not null,
  redirect_uris text[] not null default '{}',
  scopes text[] not null default array['openid','profile','email']::text[],
  is_public boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.pocu_id_authorization_codes (
  code_hash text primary key,
  client_id text not null references public.pocu_id_oauth_clients(client_id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  redirect_uri text not null,
  scopes text[] not null default '{}',
  code_challenge text,
  nonce text,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists pocu_id_auth_codes_expires_idx on public.pocu_id_authorization_codes(expires_at);

create table if not exists public.pocu_id_connected_apps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  app_slug text not null,
  scopes text[] not null default '{}',
  connected_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique(user_id, app_slug)
);
create index if not exists pocu_id_connected_apps_user_idx on public.pocu_id_connected_apps(user_id);

create table if not exists public.pocu_id_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null default 'system',
  title text not null,
  body text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists pocu_id_notifications_user_created_idx on public.pocu_id_notifications(user_id, created_at desc);

create table if not exists public.pocu_id_user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  theme text not null default 'dark',
  language text not null default 'ru',
  email_notifications boolean not null default true,
  security_notifications boolean not null default true,
  profile_visibility text not null default 'public',
  delete_requested_at timestamptz
);

create table if not exists public.pocu_id_login_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  ip_address inet,
  user_agent text,
  success boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists pocu_id_login_history_user_created_idx on public.pocu_id_login_history(user_id, created_at desc);

create table if not exists public.pocu_id_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_label text,
  user_agent text,
  ip_address inet,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index if not exists pocu_id_sessions_user_idx on public.pocu_id_sessions(user_id, created_at desc);

create table if not exists public.pocu_id_backup_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists pocu_id_backup_codes_user_idx on public.pocu_id_backup_codes(user_id);

alter table public.pocu_id_profiles enable row level security;
alter table public.pocu_id_oauth_clients enable row level security;
alter table public.pocu_id_authorization_codes enable row level security;
alter table public.pocu_id_connected_apps enable row level security;
alter table public.pocu_id_notifications enable row level security;
alter table public.pocu_id_user_settings enable row level security;
alter table public.pocu_id_login_history enable row level security;
alter table public.pocu_id_sessions enable row level security;
alter table public.pocu_id_backup_codes enable row level security;

revoke all on public.pocu_id_profiles, public.pocu_id_oauth_clients, public.pocu_id_authorization_codes, public.pocu_id_connected_apps, public.pocu_id_notifications, public.pocu_id_user_settings, public.pocu_id_login_history, public.pocu_id_sessions, public.pocu_id_backup_codes from anon, authenticated;
grant all on public.pocu_id_profiles, public.pocu_id_oauth_clients, public.pocu_id_authorization_codes, public.pocu_id_connected_apps, public.pocu_id_notifications, public.pocu_id_user_settings, public.pocu_id_login_history, public.pocu_id_sessions, public.pocu_id_backup_codes to service_role;

create or replace function public.pocu_id_create_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.pocu_id_profiles(id, username, display_name, email_verified)
  values (new.id, coalesce(nullif(new.raw_user_meta_data->>'username',''), 'user-' || substr(new.id::text,1,8)), nullif(new.raw_user_meta_data->>'display_name',''), (new.email_confirmed_at is not null))
  on conflict (id) do nothing;
  insert into public.pocu_id_user_settings(user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end;
$$;
drop trigger if exists pocu_id_auth_user_created on auth.users;
create trigger pocu_id_auth_user_created after insert on auth.users for each row execute procedure public.pocu_id_create_profile();
