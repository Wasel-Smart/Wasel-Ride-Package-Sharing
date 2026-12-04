# Supabase schema and Edge Function reconciliation

**Audit date:** 2026-12-04  
**Target project:** `abkppuprydocccriuitk`  
**Project URL:** `https://abkppuprydocccriuitk.supabase.co`  
**Method:** Read-only catalog queries and inspection of the deployed `make-server-0b1f4071` function. No production writes were performed.

## Executive result

The connected project is active, but it is not schema-compatible with the deployed Wasel Edge Function contract. This is a release blocker. Do not deploy the current Edge Function against this database or run the repository migration folder wholesale.

## Verified live state

- PostgreSQL 17.12; project active.
- 59 public base tables; 58 have RLS enabled.
- 34 RLS-enabled tables have no policies. This means ordinary `anon`/`authenticated` Data API access is denied for those tables; service-role Edge Function access bypasses RLS. This is primarily a functionality/contract issue, not evidence of public read access.
- Public migration history contains only:
  - `20260125000000_profile_change_history`
  - `20260210000000_baseline_schema`
- Four Edge Functions are active: `make-server-0b1f4071`, `stripe-setup`, `stripe-webhook`, and `stripe-worker`. All currently report `verify_jwt=false`; confirm each function performs its own appropriate authentication/signature verification before changing this setting.
- The deployed `make-server-0b1f4071` bundle contains 39 source files.

## Confirmed contract mismatches

### 1. Identity

The deployed Edge Function's `ensureCanonicalUserForAuth` reads and inserts `public.users`, filtering by `auth_user_id`. The live database has no `public.users` relation. It has `public.profiles`, whose current shape does not include the full canonical user contract expected by the handler (`auth_user_id`, `phone_number`, `verification_level`, `phone_verified_at`, `profile_status`).

**Impact:** profile bootstrap and authenticated workflows that require a canonical user can fail.

### 2. Trips

The deployed trip handler selects and writes these fields on `public.trips`: `trip_id`, `origin_city`, `destination_city`, `departure_time` as a timestamp, `trip_status`, `allow_packages`, `package_capacity`, and `package_slots_remaining`.

The live `trips` relation instead exposes the baseline contract: `id`, `from_location`, `to_location`, `departure_date` (date), `departure_time` (time), `status`, `total_seats`, and `available_seats`. It does not expose the required city/status/package aliases.

**Impact:** trip search, trip detail, publishing, and package-capacity paths are not compatible with the live table.

### 3. Bookings

The deployed booking handler calls `public.app_create_ride_booking` with a seven-argument contract. That RPC is absent from the live project.

The live `bookings` table exists, but its shape is the baseline contract (`id`, `trip_id`, `passenger_id`, `seats_requested`, `total_price`, etc.) and does not fully match the runtime booking row contract (`booking_id`, `amount`, and other later fields).

**Impact:** atomic booking creation cannot succeed against the current database.

### 4. Driver and wallet contracts

The deployed handlers expect canonical driver fields such as `driver_id`, `user_id`, `driver_status`, `background_check_status`, and `verification_level`. The live `drivers` table currently has `id`, `license_number`, `status`, and `verification_status`, with no `user_id` column in the inspected schema.

The deployed wallet code expects `wallet_id`, `currency_code`, `wallet_status`, and `pending_balance`. The live `wallets` table has `id`, `user_id`, `balance`, `currency`, and `is_active`.

**Impact:** driver identity/approval and wallet operations are not aligned.

### 6. Missing relations referenced by the deployed Edge bundle

A static scan of the deployed Edge bundle found references to 45 distinct public relations. The following 32 are not present as public tables or views in the live project:

`active_trips`, `communication_deliveries`, `communication_preferences`, `conversation_members`, `corporate_credits`, `data_deletion_requests`, `data_export_requests`, `gdpr-exports`, `growth_events`, `invoices`, `mobility_corridors`, `organization_members`, `organizations`, `otp_sessions`, `package_events`, `packages`, `payment_methods`, `reports`, `ride_bookings`, `trip_presence`, `user_consents`, `users`, `verification_audit_log`, `verification_checks`, `verification_documents`, `verification_fraud_signals`, `verification_provider_requests`, `verification_records`, `verification_risk_assessments`, `verification_runs`, `verification_webhook_events`, `withdrawal_requests`.

Some features may create optional operational tables at runtime. Each missing relation must therefore be classified by its handler and initialization path before creating it. Do not blindly create all of them.

### 5. Frontend direct-query views

The mobile ride search in `mobile/src/services/ride.ts` queries `v_trips_public`, `v_drivers_public`, and `v_users_public`. None of those three views exists in the live project. The existing public trip views are `active_trips_with_driver`, `trip_search_view`, and `v_trips_with_driver`; they use the baseline `id/from_location/to_location/status/departure_date` contract. The existing views are marked `security_invoker=true` and have SELECT grants, but the underlying `profiles` SELECT policies only expose a user's own profile, so a direct public view join does not provide other drivers' profile rows.

The web direct-Supabase trip service also selects the newer `trip_id/origin_city/destination_city/trip_status` columns from `trips`, which are absent. The mobile direct query and web direct query therefore both disagree with the live schema. Do not switch to a broader SECURITY DEFINER view or add a public profiles policy as a shortcut; expose only deliberately approved public driver fields through a reviewed server-side contract.

### 7. RLS and function grants

34 RLS-enabled tables have no policies, including `conversations`, `driver_documents`, `drivers`, `vehicles`, and `wallets`. Direct client access to those tables is denied until deliberate policies and grants are added. Do not add broad authenticated policies.

Catalog inspection found six Wasel SECURITY DEFINER functions without a pinned `search_path`: `convert_currency`, `get_active_countries`, `get_country_config`, `cleanup_old_profile_changes`, `handle_new_user`, and `log_profile_change`. The first three are executable by `anon` and `authenticated`; the latter three are internal trigger/maintenance functions. A targeted forward migration and rollback have now been added to this branch to pin these functions to `public, pg_temp`. This is a code change only and has **not** been applied to the live database. Three `st_estimatedextent` overloads are PostGIS extension functions and are excluded from the Wasel migration.

## Target mismatch

The repository's production environment checklist and previous deployment configuration reference Supabase project `zexlxabdcsjefptmjhuq`, while this audit target is `abkppuprydocccriuitk`. These are different projects. The Vercel production environment could not be inspected during the earlier audit, so it is not yet proven that the deployed website points to this newly connected project.

Do not change Vercel environment variables or repoint production until the intended production project is explicitly confirmed and the current deployment configuration is accessible.

### 8. Why replaying the missing migration chain is not a safe shortcut

The repository contains a legacy cutover migration `20260326080000_legacy_public_table_cutover.sql` followed by `20260327090000_production_operating_model.sql`. The cutover only renames `trips` when the existing table lacks `driver_id`, and only renames `bookings` when it lacks `passenger_id`. This live project already has both columns, despite lacking the newer runtime fields. The operating-model migration then uses `CREATE TABLE IF NOT EXISTS`, which will not reshape those existing tables. It also does not fully reconcile the existing `drivers` and `wallets` tables.

Therefore, simply applying the missing migration files in timestamp order will still leave key tables incompatible. A separate, explicitly designed data-preserving cutover is required. It must account for existing foreign keys and map legacy `profiles.id` identities to canonical `users.id` and `drivers.driver_id` without losing booking, trip, vehicle, or wallet history.

## Required repair sequence

1. Confirm which Supabase project is the intended production source of truth.
2. Take and verify a restorable database backup before any DDL or data migration.
3. Build a schema reconciliation matrix for every deployed Edge handler and direct frontend query.
4. Choose one canonical identity model. Reconcile `profiles` and the expected `users` contract without breaking existing foreign keys or auth identities.
5. Reconcile trips, drivers, bookings, wallets, packages, and payment schemas. Preserve current data and use explicit backfills/compatibility views or staged migrations where appropriate.
6. Add and test the missing atomic booking RPC, including locking, capacity, price derivation, phone verification, self-booking prevention, idempotency, and grants.
7. Add least-privilege RLS policies and table grants based on actual frontend access patterns. Keep service-role-only operations inaccessible to public roles.
8. Deploy Edge Functions only after schema compatibility tests pass.
9. Run integration and end-to-end tests against a staging copy, then verify production health after an approved release.

## First code repair prepared in this branch\n\n- `supabase/migrations/20261204010000_pin_search_path_existing_security_definer_functions.sql` pins the six existing Wasel SECURITY DEFINER functions to `search_path = public, pg_temp` and asserts the setting.\n- Matching rollback file is present under `supabase/migrations/rollback/`. The rollback intentionally warns that it restores the unsafe configuration.\n- This migration has not been executed against production and still needs to be tested on an isolated staging database before approval.\n\n## Explicitly not done

- No production SQL writes, DDL, migration repair, or data updates.
- No Edge Function deployment.
- No Vercel environment changes.
- No credentials or secrets were read.
- No migrations were pushed or marked as applied.

This document is an audit baseline, not a certification that the whole application has been exhaustively tested.
