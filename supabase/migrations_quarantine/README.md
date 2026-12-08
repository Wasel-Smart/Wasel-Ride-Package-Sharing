# migrations_quarantine

Files here are NOT applied by `supabase db push` (the CLI only reads `supabase/migrations/*.sql`).

## 20261017000000_rls_price_and_view_hardening.sql
Moved out of `supabase/migrations/` on 2026-10-18. Its own header says it must not be pushed to
production as written: it targets the legacy local schema (`profiles`, `kv_store_0b1f4071`,
`trips.id`, `v_user_bookings`). On production the `guard_booking_pricing` trigger would raise
`column t.id does not exist` on every booking insert, and `.github/workflows/deploy.yml` runs
`supabase db push` automatically on every push to main/master.

To bring it back: run `supabase db pull`, rewrite sections 1-3 against the real schema (`trips.trip_id`,
no `profiles`), test on a staging project, then move it back into `supabase/migrations/` with a
fresh timestamp. Rollback companion: `supabase/migrations/rollback/20261017_rls_price_and_view_hardening_rollback.sql`.

## 20260310_security_performance_fixes.sql
Moved out of `supabase/migrations/` on 2026-12-08. It targets the retired local schema (`kv_store_0b1f4071`, legacy `trips.id`, and `profiles`) and fails on the current migration chain because the KV table is not present. The consolidated `20260210000000_baseline_schema.sql` already carries the relevant policy, trigger, and function definitions adapted to the current schema; only two legacy profile indexes are intentionally absent. Do not restore this file as-is.

## 20260320000000_w_mobility_platform_complete.sql
Quarantined on 2026-12-08. This legacy schema migration conflicts with the consolidated baseline (`trips` is created twice and the enum definitions disagree) and its old `users`/`driver_profiles`/`trip_bookings` model is superseded by `20260327090000_production_operating_model.sql`. Its legacy `referrals` table is not part of the canonical user model; referral redemption needs a separately designed migration and must not be restored from this file as-is.

## spatial_ref_sys RLS hardening
A read-only RLS migration was prepared but not applied. Supabase reports `public.spatial_ref_sys` is owned by `supabase_admin`; the connected SQL executor is `postgres` and is not a member of the owner role. The attempted migration failed before changing privileges or RLS. Keep the SQL quarantined until a table-owner-authorized path is available; do not change extension ownership as a workaround.

## 20261017000000_rls_price_and_view_hardening.sql (re-quarantined)
This file was reintroduced into the active migration directory despite the earlier quarantine record. It creates `guard_booking_pricing()` against the legacy `trips.id` column and legacy booking fields. The canonical schema uses `trips.trip_id`; the trigger would fail every booking insert. Its `CREATE OR REPLACE VIEW ... SELECT b.*` also fails when it would remove/reorder existing view columns. The later `20261102000000_schema_hygiene_completeness.sql` safely drops and recreates the invoker views, and current booking payment integrity is handled by the canonical booking RPC migrations. Keep this migration quarantined unless it is rewritten and validated against the canonical schema.

## 20261019000000_materialize_user_stats.sql
Quarantined on 2026-12-08. It materializes `v_user_stats` using legacy columns (`bookings.status`, `trips.status`, `notifications.read_at`) that do not exist in the canonical contract (`booking_status`, `trip_status`, `is_read`). It also conflicts with `20261102000000_schema_hygiene_completeness.sql`, which drops and recreates `v_user_stats` as a SECURITY INVOKER regular view. Keep this migration out of the active chain unless it is redesigned around the canonical schema and RLS-safe access.
