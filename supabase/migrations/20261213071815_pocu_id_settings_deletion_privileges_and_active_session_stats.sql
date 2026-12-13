create or replace function public.pocu_id_admin_overview(p_since date, p_today date)
returns jsonb language sql stable security definer set search_path = '' as $$
with days as (
 select generate_series(p_since::timestamp,p_today::timestamp,interval '1 day')::date as day
), daily as (
 select (created_at at time zone 'UTC')::date as day,count(*)::integer as users
 from public.pocu_id_profiles
 where created_at >= p_since::timestamptz and created_at < (p_today+1)::timestamptz group by 1
), status_counts as (
 select status,count(*)::integer as total from public.pocu_id_deletion_requests group by status
)
select jsonb_build_object(
 'stats',jsonb_build_object(
  'totalUsers',(select count(*)::integer from public.pocu_id_profiles),
  'verifiedUsers',(select count(*)::integer from public.pocu_id_profiles where email_verified=true),
  'todayUsers',(select count(*)::integer from public.pocu_id_profiles where created_at>=p_today::timestamptz and created_at<(p_today+1)::timestamptz),
  'activeSessions',(select count(*)::integer from auth.sessions where not_after is null or not_after>now()),
  'activeApps',(select count(*)::integer from public.pocu_id_connected_apps where revoked_at is null),
  'pendingDeletions',(select count(*)::integer from public.pocu_id_deletion_requests where status not in ('completed','cancelled')),
  'recentLogins',(select count(*)::integer from public.pocu_id_login_history where created_at>=p_since::timestamptz)
 ),
 'growth',coalesce((select jsonb_agg(jsonb_build_object('date',to_char(days.day,'YYYY-MM-DD'),'users',coalesce(daily.users,0)) order by days.day) from days left join daily using(day)),'[]'::jsonb),
 'deletionStatuses',coalesce((select jsonb_object_agg(status,total) from status_counts),'{}'::jsonb)
);
$$;
revoke all on function public.pocu_id_admin_overview(date,date) from public,anon,authenticated;
grant execute on function public.pocu_id_admin_overview(date,date) to service_role;
revoke insert,update on table public.pocu_id_user_settings from authenticated;
grant insert(user_id,theme,language,email_notifications,security_notifications,profile_visibility) on table public.pocu_id_user_settings to authenticated;
grant update(theme,language,email_notifications,security_notifications,profile_visibility) on table public.pocu_id_user_settings to authenticated;
