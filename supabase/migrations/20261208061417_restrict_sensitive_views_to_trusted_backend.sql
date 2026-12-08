begin;
revoke select on table public.trip_search_view from anon, authenticated;
revoke select on table public.backup_status from anon, authenticated;
commit;
