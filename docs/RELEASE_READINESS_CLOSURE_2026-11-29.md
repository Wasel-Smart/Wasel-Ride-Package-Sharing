# Wasel release-readiness closure — 2026-11-29

## Current disposition

**Not certified for production release yet.** This record separates repository evidence from provider-side and live-system evidence. A green source build alone is not a release sign-off.

## Repository findings

- The repository already contains OpenAPI assets: `docs/openapi/wasel-v1.yaml`, four service contracts under `api-contracts/`, and contract tests under `tests/integration/`. Therefore the original claim that there is no OpenAPI specification is stale. The remaining work is to verify that the contracts cover the deployed Edge Function routes and that CI validates actual handler behavior.
- The static Jordan bus seed data still records `2026-03-30` as its verification date. The stale flag is already computed at a 60-day threshold and the booking form displays a warning.
- This closure branch centralizes the booking policy in `canBookBusRoute`: stale static schedules are blocked, live results remain bookable, and unknown provenance fails closed. The booking form also avoids labeling stale data as currently verified. Four unit tests cover stale, fresh, live and unknown-provenance cases.
- This closure branch moved 37 static native-element style objects in `FindRidePage.tsx` into CSS utility classes. Ten style objects remain in that page (dynamic values and/or component style props); the reported 141-file total has not been re-audited and this cleanup is partial, not complete.
- The repository contains a credential rotation migration/checklist and credential rotation guides. These are documentation only; they do not rotate provider credentials.

## Required release blockers

### P0 — credential rotation and exposure response (manual/provider access)

- Identify exposed credential types from Git history without printing their values.
- Rotate/revoke privileged Supabase credentials, JWT signing material where compromised, Stripe secret and webhook signing secret, CliQ/provider credentials, and any other exposed secrets with their issuing providers.
- Treat Supabase anon/publishable keys as client-visible keys; verify they are the intended publishable key and use RLS. Do not confuse them with service-role keys or JWT signing secrets.
- Update Vercel, Supabase Edge Function secrets, GitHub Actions, mobile/build environments, and any external workers.
- Verify new credentials with safe integration smoke tests; verify old privileged credentials are revoked.
- Review Git history, forks, logs, artifacts and deployments for exposure. History rewriting does not replace rotation.
- Record the operator, timestamp, credential class (never its value), verification evidence and rollback plan in the restricted operational record.

### P1 — bus data

- Verify route, departure, arrival, fare, pickup/dropoff and operating days against the operator or direct confirmation.
- Until verified, static schedule booking remains disabled by this branch; live provider results are not blocked.
- Do not label static schedules as live availability. Do not invent an operator API.
- If a provider API/contract is unavailable, publish a curated schedule only after verification and maintain its source and last-verified date.

### P1 — API contract coverage

- Audit `docs/openapi/wasel-v1.yaml` and the service contracts against every deployed `make-server-0b1f4071` route.
- Add missing routes/schemas only from actual handlers.
- Ensure CI runs contract validation and rejects undocumented/breaking changes.
- Validate auth, error envelopes, webhook payloads, and response shapes.

### P2 — inline style debt

- This branch has extracted 37 static style objects from `FindRidePage.tsx` into namespaced CSS classes.
- Re-count inline style attributes across all web files; the 141-file report is not yet verified against current `master`.
- Continue small-batch refactors using existing Wasel tokens; preserve justified dynamic values and component-specific style props.
- Verify RTL, dark mode, responsive behavior and visual regression before merge.

## Release evidence still required

- CI run for this branch: type-check, lint, unit/coverage, contract tests, E2E, build, security scans.
- Bus tests proving stale static routes cannot be booked and live results remain bookable.
- Provider-side credential rotation evidence and old-key revocation.
- Staging payment and CliQ sandbox smoke tests.
- Supabase migration/RLS/security advisor review and production configuration checks.
- Production smoke test, monitoring confirmation, backup/restore drill and rollback rehearsal.

## Release decision

Do not mark 100% release-ready until all P0/P1 blockers are closed with evidence, CI is green on the release candidate, and the production smoke test succeeds. Medium inline-style debt may be tracked separately if it causes no functional/security regression and has an owner and deadline.


## CI-discovered migration defect (2026-11-29)

- The PR's local RLS migration replay exposed that the legacy
  `20260310_security_performance_fixes.sql` referenced obsolete columns including
  `profiles.is_verified` and `trips.user_id`. The canonical schema instead uses
  `id_verified` and `trips.driver_id`; the old migration also assumed other
  non-existent trip and review columns.
- Replaced the incompatible legacy policy/trigger/view body with idempotent indexes
  based on canonical columns and safe ANALYZE statements. Canonical RLS and domain
  behavior remain owned by the baseline and later focused migrations.
- This is a source-level repair only. The clean local migration replay must rerun on
  the updated head and may reveal additional historical migration defects. Do not
  apply the migration history to production until the full replay and drift review
  are green.


## Second clean-replay defect (2026-11-29)

- After the legacy performance migration was made schema-compatible, clean Supabase startup reached `20260320000000_w_mobility_platform_complete.sql` and failed because it used the canonical `trip_status` enum with values such as `booked` and `posted`, which that enum does not define.
- Introduced a dedicated `mobility_workflow_status` enum for mobility-specific booking/package lifecycle columns, leaving the baseline-owned `trip_status` unchanged.
- The new commit must pass a fresh full migration replay before this fix is considered validated.


## Live Supabase inspection (2026-11-29)

Project `ztsuuvetsiufqzeabfbr` (Wasel14.online) is ACTIVE_HEALTHY, but its recorded migration history currently contains only:
- `20260714021551_create_kv_table_0b1f4071`
- `20261120003817_secure_phone_verification_private_storage`
- `20261120003829_enable_rls_phone_verification_private_tables`
- `20261120004911_remove_duplicate_kv_store_index`
- `20261129004437_restrict_legacy_kv_store_grants`

The live public schema currently has only `public.kv_store_0b1f4071`; the phone verification schema contains `rate_limits` and `verified_phones`. The relational `profiles`, `trips`, `bookings`, payments and related tables expected by the repository's current Edge Function code are not present in the live database. Do not deploy the repository's relational Edge Function or push its baseline/feature migrations to production until a separately reviewed, ordered cutover plan and verified backup/restore are in place.

The live deployed `make-server-0b1f4071` Edge Function (version 4) is also not the repository's current implementation: its deployed source is a small Hono wrapper around an older KV-backed mobility snapshot and a demo booking endpoint, while the repository's `supabase/functions/make-server-0b1f4071/index.ts` routes trips, bookings, payments, identity, trust, GDPR, chat, moderation and communications. This deployment/source divergence is a release blocker. A function deploy without the required live schema would risk runtime failures and data loss; no production deployment was attempted.

Live Supabase advisor observations:
- RLS enabled with no policies on `phone_verification_private.rate_limits` and `verified_phones`; direct anon/authenticated SELECT grants are absent. This is expected for service-only private tables, but confirm all intended RPC/function execution privileges remain tightly scoped.
- RLS enabled with no policies on `public.kv_store_0b1f4071`; anon/authenticated SELECT grants are absent and service_role SELECT is present. This matches the service-only access design; continue validating write/delete privileges and function-only access.
- One unused KV index is reported. Do not drop it solely from one snapshot; confirm workload and usage window first.

Supabase project access is available, but the other previously referenced project ID was not accessible. Use `ztsuuvetsiufqzeabfbr` as the live Wasel14.online project for subsequent checks.


### Live phone-verification access-control verification

Read-only SQL checks on the live project confirmed:
- `anon` and `authenticated` have no SELECT/INSERT/UPDATE/DELETE privileges on the KV or phone-verification tables.
- `service_role` has SELECT/INSERT/UPDATE/DELETE on the KV table; it has no direct table privileges on the private phone-verification tables.
- The two phone-verification SECURITY DEFINER RPCs have a fixed search_path (`pg_catalog, phone_verification_private`) and EXECUTE is granted only to `service_role`, not anon/authenticated.
- No active `cron.job` relation is present in this project; do not assume DB cron monitoring is configured.

These observations support the current service-only data-access boundary. They do not prove the full OTP user journey works; send/verify delivery, expiry, wrong-code rejection, and Auth metadata synchronization still require a real test account and provider-side execution evidence.


## Follow-up CI findings and source fixes (2026-11-29)

- The latest observed PR CI run passed the main unit suite/coverage threshold, route contracts, translation checks, static RLS coverage, web lint, Edge Function lint/tests/type-check/bundling, backend wiring, TypeScript, OAuth configuration, dependency audit, RBAC audit, and secret scans.
- Mobile lint failed on three loose equality comparisons and three obsolete ESLint suppression comments. The PR branch now uses explicit null/undefined checks, removes obsolete suppressions, and imports React Native `Appearance` directly. These source fixes still require a fresh CI run to verify.
- The local Supabase replay failed at the package table because `packages.status` used `trip_status DEFAULT 'posted'`. The PR branch now changes that column to `mobility_workflow_status DEFAULT 'posted'`. This source fix still requires a fresh clean replay.
- The Supabase container startup also reported registry `Data limit exceeded` errors while pulling images. The migration replay proceeded far enough to expose the SQL enum defect, but a fresh runner with successful image pulls is still required for a complete replay.
- The live DB drift job reported success while skipping project linking, migration-history dry run, and schema diff because provider credentials were unavailable. It is NOT evidence of zero drift.
- The deploy workflow failed its verification gate because production observability configuration is incomplete: `VITE_SENTRY_DSN`, `VITE_APP_INSIGHTS_CONNECTION_STRING`, and `TWILIO_AUTH_TOKEN` (or `TWILIO_WEBHOOK_SIGNING_SECRET`) were absent. Configure real values in their respective providers and deployment secret stores; never substitute placeholders. No production deployment was attempted.
- Build, Lighthouse, visual regression, and E2E smoke jobs were skipped after earlier failures. They remain unverified release gates.


## Latest validation findings and corrective commits (2026-11-29, 02:30 UTC)

- CI's mobile job exposed that `Appearance` is not exported by the resolved React Native type surface in this project. Replaced it with React Native's supported `useColorScheme()` hook, which also subscribes to system appearance changes through the hook lifecycle. This change still needs a fresh mobile type-check/lint/test run.
- The clean local database replay progressed past the earlier enum issue and exposed a legacy-table collision: the baseline migration creates `public.drivers(id)`, while the production operating-model migration expects `public.drivers(driver_id)`. The prior cutover checked the wrong identifiers for several legacy tables. Updated the cutover to preserve incompatible legacy drivers, trips, bookings, packages, wallets and transactions under explicit legacy names before the canonical production tables are created. This is a source-level compatibility fix only; it must pass a complete clean migration replay and data-preservation review before use.
- Added `workflow_dispatch` to the CI workflow so a maintainer can run the full validation suite deliberately after the release branch is reconciled.
- The current CI result still reflects the previous commit and is not proof that these latest fixes pass. The most recent observed failures were mobile TypeScript (`Appearance` export) and local migration replay (`drivers.driver_id` FK target missing). A fresh run is mandatory.
- The current Vercel GitHub statuses still show build-rate-limit and account-deployment-blocked failures. The deployment pipeline's verification gate also reports the missing Twilio webhook signing credential. Production deployment remains blocked until the Vercel account restriction is resolved and required provider secrets are configured.
- The production Supabase migration history remains five migrations, and the production public schema remains a KV table rather than the relational schema required by the repository runtime. No production DDL or Edge Function replacement was attempted.
