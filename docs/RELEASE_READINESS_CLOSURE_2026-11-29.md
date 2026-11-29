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
