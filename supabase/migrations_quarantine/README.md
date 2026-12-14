# migrations_quarantine

## 20260320000000_w_mobility_platform_complete.sql
Moved out of the active migration chain because it is a second standalone legacy schema, not an incremental migration. It re-declares types already created by the consolidated 20260210000000 baseline (including `trip_status`) and creates legacy `users`, `driver_profiles`, and related tables that conflict with the current canonical `public.users` / `trip_status_v2` model. Applying it after the baseline fails with `type "trip_status" already exists` and is not present in the connected production project's applied migration history.

Do not restore this file as-is. Reconcile the intended business objects against a fresh `supabase db pull` and create a new additive migration only after staging validation.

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
Moved out of active migrations because it targets the legacy schema (`profiles`, `kv_store_0b1f4071`,
`trips.id`, `bookings.status`, and legacy `reviews`). The current canonical schema uses `public.users`,
`trips.trip_id`, and different booking/review contracts. The file fails local reset when the legacy KV
table is absent and would otherwise apply incompatible policies, indexes, triggers, and views.

This migration is not present in the connected production project's applied migration history.
Do not restore it as-is. Rebuild only the required indexes, policies, and functions against a fresh
`supabase db pull` of the canonical schema, then test on staging before creating a new timestamped migration.
