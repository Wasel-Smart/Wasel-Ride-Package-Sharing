# Live Supabase Contract Reconciliation — abkppuprydocccriuitk

**Audit date:** 2026-12-04  
**Target:** `https://abkppuprydocccriuitk.supabase.co`  
**Database:** PostgreSQL 17.12  
**Mode:** Read-only inspection  
**Decision:** **NO-GO for deployment or migration push until the canonical contract is reconciled.**

This report is specific to project `abkppuprydocccriuitk`. It must not be conflated with the earlier DBA migration plan for project `zexlxabdcsjefptmjhuq`.

## 1. Live snapshot

- 59 tables exist in `public`.
- 58 ordinary public tables have RLS enabled; `spatial_ref_sys` is the expected extension-owned exception.
- 34 RLS-enabled tables currently have no policies. These tables are deny-by-default for roles subject to RLS, but this can break intended client access. Each table needs an explicit access classification before policies are added.
- 67 public policies exist. Several core tables have duplicate permissive policies, which combine with OR semantics and need consolidation after checking intended access.
- Only two migration-history rows are recorded: `20260125000000` and `20260210000000`.
- The inspected application tables are empty: profiles, drivers, vehicles, trips, bookings, wallets and payments. The Auth user count is also zero at inspection time. This lowers current data-migration risk, but it is only a point-in-time snapshot; recheck all counts immediately before a write and still preserve dependencies, triggers, grants and auth integration.
- Four Edge Functions are deployed: `make-server-0b1f4071`, `stripe-worker`, `stripe-setup`, and `stripe-webhook`.
- Compared with the 35 tables declared in `src/utils/supabase/database.types.ts`, only 12 currently exist in `public`; 23 are missing: `communication_deliveries`, `communication_preferences`, `data_deletion_requests`, `data_export_requests`, `dead_letter_messages`, `demand_alerts`, `event_outbox`, `growth_events`, `ops_aggregates`, `otp_sessions`, `package_events`, `packages`, `payment_methods`, `referrals`, `ride_bookings`, `scheduled_pickups`, `support_ticket_events`, `support_tickets`, `trip_presence`, `user_consents`, `user_settings`, `users`, and `verification_records`.

## 2. Confirmed runtime/schema mismatches

| Runtime expects | Live schema exposes | Impact |
|---|---|---|
| `public.users` | `public.profiles`; no `public.users` | Authentication/profile resolution in the current Edge Function cannot work as written |
| `drivers.driver_id`, `drivers.user_id`, `drivers.driver_status` | `drivers.id`, no `user_id`, `status` | Driver lookup and authorization contract mismatch |
| `trips.trip_id`, `origin_city`, `destination_city`, `trip_status`, `allow_packages`, `package_capacity` | `trips.id`, `from_location`, `to_location`, `status`; canonical columns absent | Trip search, create, detail and list handlers cannot use their current select/insert contract |
| `bookings.booking_id`, `booking_status`, `amount`, `seat_number` | `bookings.id`, `status`, `total_price`, `seats_requested`; canonical columns absent | Booking handlers and current atomic booking RPC contract are incompatible |
| `app_create_ride_booking(...)` | RPC not present | Booking creation cannot complete through the current handler |
| `verification_records`, `packages`, `commission_config` | Tables absent | Related verification, package and commission workflows need migration/deployment reconciliation |
| 23 of 35 typed frontend tables | Not present in `public` | Many frontend features have no backing table in this project; confirm which are launch-critical before adding schemas or disabling routes |

The live legacy tables have foreign keys to `profiles(id)`; for example, `trips.driver_id` and `bookings.passenger_id` reference profiles. The runtime's canonical model instead expects a distinct `users` table and driver records keyed by `driver_id`.

## 3. Important migration-order hazard

The repository's `20260326080000_legacy_public_table_cutover.sql` only renames legacy `trips` when the existing table lacks `driver_id`, and only renames `bookings` when it lacks `passenger_id`.

Those columns already exist in this live database, but their foreign keys and primary keys still use the legacy profile-based model (`trips.id`, `bookings.id`). Therefore, the cutover migration's current shape checks would not rename these tables. The following `20260327090000_production_operating_model.sql` uses `CREATE TABLE IF NOT EXISTS`, which would then leave the incompatible existing tables in place rather than converting them.

**Do not run the migrations in filename order or run `supabase db push` against this project.** A reviewed, project-specific additive/transform migration is required first. Preserve legacy data and foreign keys; do not drop or rename tables until the full dependency graph and rollback are reviewed.

A second issue exists in the current booking path: `bookings.ts` sends `pending_driver`, but the repository's `booking_status_v2` enum in the operating-model migration does not include that value. The API state model and SQL enum must be reconciled before enabling the RPC.

## 4. Security observations

- Core tables have overlapping policies. For example, `trips` has multiple public SELECT policies and multiple INSERT/UPDATE ownership policies. PostgreSQL permissive policies combine with OR, so duplicate policies must be reviewed as a set, not independently.
- The catalog reports SECURITY DEFINER functions `get_country_config`, `get_active_countries`, and `convert_currency` executable by anon/authenticated. Their definitions and data exposure must be reviewed; these may be intentional public read/calculation APIs. Do not revoke them blindly.
- PostGIS contributes additional SECURITY DEFINER functions; treat extension-owned functions separately.
- The 34 policy-free RLS tables are not automatically a vulnerability. They are inaccessible to client roles under RLS unless another access path exists; classify them as service-only or define narrow participant policies.

## 5. Supabase Advisor snapshot (2026-12-04)

The live project advisors add the following items. Counts are lint findings, not unique objects unless stated:

- **Security:** 36 functions with mutable `search_path` (WARN); 6 SECURITY DEFINER functions executable by anon/authenticated (WARN; includes three PostGIS overloads and three application helpers); 90 multiple-permissive-policy findings reported across role/action combinations (WARN); 63 RLS-enabled tables without policies across the inspected schemas (INFO); 3 extensions installed in `public` (WARN); and one extension-owned `public.spatial_ref_sys` table without RLS (ERROR lint).
- **Performance:** 35 foreign keys without covering indexes (INFO); 59 RLS policies with per-row auth/current-setting evaluation (WARN); 207 unused-index findings (INFO); 90 multiple-permissive-policy findings (WARN); and 4 duplicate-index pairs (WARN).
- **Health:** no health lints returned.

Do not bulk-fix these counts. In particular, unused indexes require workload evidence before removal; SECURITY DEFINER functions require body/privilege review; and multiple permissive policies must be consolidated only after the intended public/participant access model is specified. The `spatial_ref_sys` finding is extension-owned and should not be altered casually.

The Supabase branch listing also reported the default `main` branch as `MIGRATIONS_FAILED` while its preview project status was `ACTIVE_HEALTHY`. Treat this as an operational warning and investigate branch/migration logs before using it as a staging validation target.

## 6. Required remediation sequence

1. Freeze the target project identity and retain a verified backup/restore point.
2. Export the complete live schema, constraints, indexes, triggers, policies, grants, function definitions and migration history.
3. Build a data-preserving canonical transition for `profiles → users`, `drivers`, `vehicles`, `trips`, `bookings`, and `wallets`. Since the inspected business tables are empty, validate counts again immediately before any write; never assume they remain empty.
4. Resolve booking status vocabulary and implement the atomic booking RPC against the chosen canonical table contract. Confirm seat allocation and pricing with concurrency tests.
5. Review every public RLS policy and function grant against the actual user/driver ownership model.
6. Generate database types from the reconciled schema and update Edge Function/frontend contracts together.
7. Test on a disposable clone first, then staging. Run auth, trip search/create, booking/cancellation, driver verification, wallet and Stripe webhook end-to-end tests.
8. Only after a successful restore rehearsal, backup verification, and owner/DBA approval should a production change plan be considered.

## 7. Verification status

- [x] Correct project connected and identified
- [x] Read-only catalog and migration-history inspection
- [x] Core schema/runtime mismatches confirmed
- [x] Migration-order hazard identified
- [ ] Full schema/trigger/grant export and dependency review
- [ ] Reconciliation migration drafted and tested on a disposable clone
- [ ] Edge Function and frontend contract tests pass
- [ ] Staging end-to-end tests pass
- [ ] Production backup/restore rehearsal and owner approval
- [ ] Production migration execution

No production schema, data, credentials, Edge Function deployments or Vercel settings were changed during this audit.
