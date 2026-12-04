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


## 20260320000000_w_mobility_platform_complete.sql
Moved out of `supabase/migrations/` on 2026-12-04. This file defines an alternate legacy schema with duplicate public enum names (`trip_status`, `payment_status`, `payment_method`) and a second incompatible `public.trips` table. The canonical baseline already defines the current trip model, and the later `20260327090000_production_operating_model.sql` is the intended incremental model migration. No application source references its legacy-only `driver_profiles` or `trip_bookings` tables.

It is retained here for history but must not be replayed after the consolidated baseline. Reintroducing it requires a deliberate schema merge and a fresh migration tested against a clean database.
