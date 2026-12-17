# Wasel — work status and remaining items (updated 2026-12-17)

Entries below include dated historical updates; use the latest update and the [9+ production-readiness gates](production-readiness/9-plus-release-gates.md) for current evidence. Do NOT run `supabase db push` from this checkout (see `supabase/SUPABASE_BLOCKERS.md`) — migrations must go through the reconciled DBA/staging plan.

## Changed in code
- `src/platform/geo-stream-realtime.ts` — topic routing fixed (callbacks never fired before); reconnect timer cleared; `onConnectionState()`.
- `src/services/realtimeHub.ts` — filtered channels: notifications (signal only, RLS-scoped), trip status, package, driver-location broadcast (private when `VITE_REALTIME_PRIVATE_CHANNELS=true`).
- `src/hooks/useRealtimeNotifications.ts`, `useNotifications.ts` — realtime-triggered refetch; 30s poll kept as fallback.
- `src/hooks/useDriverLocationBroadcast.ts`, `src/features/driver/DriverLiveShare.tsx`, `DriverPage.tsx` — driver GPS sharing UI; availability persisted via RPC with rollback.
- `src/components/LiveTripTracking.tsx` — SOS sends auth token, stays open on failure, adds call fallback (EMERGENCY_NUMBER = '911', VERIFY); uses live driver position when < 30s old.
- `public/sw.js` — never cache /auth, /realtime, /storage or `no-store`/`private` responses; per-notification tags; exact-path click matching.
- `supabase/migrations/20261206120000_driver_availability_and_private_driver_location.sql` (+ rollback) — NOT APPLIED.

## Verified as already complete (no change needed)
- Admin users list + activate/suspend, admin disputes list + resolve (UI `src/features/admin`, handlers `supabase/functions/make-server-0b1f4071/_handlers/admin.ts`, permission-gated, paginated, status transitions validated).
- Dashboard metrics endpoint.
- Service worker precache/offline fallback, push + notificationclick handlers.

## Open items — each needs a decision or a reviewed design, not blind code
1. **Wallet withdrawals (finance)** — local source now includes finance-only AAL2 list/transition routes and UI, an atomic wallet-ledger reservation/refund migration with idempotency, append-only request events, payout-reference capture, and customer-visible web/mobile status history. The database migration and SQL behavior test are not verified against a live/local Postgres instance; Docker is unavailable in this environment, production migration history is already drifted, and no payout-provider integration is configured. Keep withdrawals behind deployment until the migration is reconciled, the SQL test passes on staging, and finance validates the manual payout procedure.
2. **Driver verification review (admin)** — the shipped review page uses `/verification/admin/*` handlers protected by the `identity:review` permission. The separate legacy `/admin/drivers/...` handlers remain behind the disabled runtime-admin/worker-secret gate and are not the page's data path. Automated and human decisions now use a service-role-only, row-locked database transaction for run/check/driver/user/record/audit changes; manual review is limited to escalated runs. The migration and injected-write-failure SQL test still need to pass on a reconciled local/staging database before release.
3. **Driver matching / package operations** — package marketplace route/capacity rules and carrier handoff status paths are audited and hardened in source. Remaining: dispatch ownership and matching-worker behavior under staging load, exact route alias data, SQL migration execution, and sender/carrier lifecycle E2E.
4. **Wasel Plus / loyalty** — `src/features/plus`, `src/services/movementMembership.ts` not yet audited; `movementMembership` has a 20261206000002 migration.
5. **Search & discovery** — `searchTrips` exists; corridors/popular not audited.
6. **Ratings / verification flows** — the immediate post-ride review endpoint now verifies server-side `trip_status=completed`, only resolves the authenticated rider's own booking and actual assigned driver, and treats identical retries as success while rejecting rating edits. Policy tests pass; verify the live review table constraints and rider/driver completion journey on staging.
7. **Email / push delivery** — queued email/SMS/WhatsApp delivery and provider callbacks audited. Intermediate Twilio states now remain `processing`, and terminal `delivered`/`failed` states cannot be downgraded by late callbacks. The worker still needs a configured live scheduler, provider credentials, staging delivery/retry evidence, and alerting validation; push and in-app remain separate delivery paths.
8. **i18n** — fixed English strings that were incorrectly Arabic in the live-trip locale chunk and replaced duplicated bilingual inline labels/toasts with locale keys. Generated `en`/`ar` catalogs balance at 2,212 keys; continue the wider RTL and text-overflow audit on real device sizes.
9. **Design 10/10** — needs rendered screenshots (`npm run test:visual`).

### Ride booking and package marketplace hardening — 2026-12-17

The ride reservation RPC now requires an open trip and a verified phone, rejects driver self-booking, finds a contiguous seat block within vehicle capacity, and persists pickup/drop-off notes. A preceding migration adds the `pending_driver` booking enum value required by the web request path. `supabase/tests/ride_booking_reservation_hardening.sql` covers successful multi-seat reservation, fragmented capacity, phone verification, self-booking, and draft-trip rejection. This SQL behavior test has not run: Docker Desktop's Linux engine is unavailable and `psql` is not installed. The migrations remain unapplied until DBA reconciliation because production migration history is drifted.

Package lifecycle work closes generic status shortcuts around assignment, cancellation, and delivery; pickup and delivery codes remain rate-limited and compare-and-set protected. Automatic/manual assignment now requires an exact route, claims trip capacity conditionally, and restores capacity if the package row changes. Staff bypasses require a reason recorded in the package event. The package marketplace Edge suite passes (27/27), and `npm run edge:check` passes across 17 functions with zero type errors. These checks do not verify the live database, worker retries, or customer/carrier journeys on staging.

### Mobile wallet retry safety — 2026-12-14

Mobile wallet transfers now send the backend-required idempotency key. The shared mobile API client recognizes a valid body key (the wallet contract's format) as opt-in for bounded retries, while malformed or absent keys still disable mutation retries. Focused API and payment tests pass (2 suites, 26 tests), and the mobile TypeScript check passes. This makes same-request network retries safe; the idempotency guarantee still depends on the configured server/database RPC being deployed and healthy.

### Driver verification review audit — 2026-12-14

The current admin UI is wired to the session-authenticated verification queue and checks `identity:review` at the page route and each handler. The older driver approval endpoints are still disabled behind runtime admin access and should not be confused with the active review flow. The decision path now calls a service-role-only Postgres function that locks the run and commits the run/check/driver/user/verification-record/audit writes as one transaction. Automated decisions also persist risk assessments and fraud signals in the same transaction; only `needs_review` runs appear in the manual queue. A SQL behavior test covers manual success, stale-review conflict, automated escalation evidence, privilege grants, and rollback after an injected mid-transaction write failure. Edge bundle/type checks pass, the verification-engine suite passes (7 tests), and targeted lint has zero errors (4 complexity/parameter warnings). This workstation has no Docker or `psql`, so the SQL test has not run; staging reconciliation and execution remain required.

### Ride review eligibility and immutability audit — 2026-12-14

The `/reviews` path no longer uses scheduled departure plus a fixed delay as proof that a ride ended. It requires the persisted trip status to be `completed`, while accepting a still-confirmed booking only to tolerate booking-status synchronization lag. The reviewee is checked against that trip's driver. A repeated identical submission replays success; a changed score/comment conflicts instead of overwriting the original rating. Exact-trip lookup now avoids a 25-booking page limit, and database lookup failures return generic errors. Four policy tests cover completion, canceled/uncompleted bookings, PostgREST relation shapes, and replay versus overwrite. Database uniqueness and the real lifecycle remain staging gates.

### Communications delivery status audit — 2026-12-14

Provider callback mapping previously converted Twilio's intermediate `processing` events to `sent`; callback handlers also replaced any existing status without guarding terminal delivery states. The handlers now persist the mapped lifecycle state and condition updates on the row not already being `delivered`, `failed`, or `cancelled`, so late events cannot regress the final result. Focused mapping tests cover Twilio/Resend states and lifecycle patches. This does not prove live provider delivery: the worker schedule, sender credentials, callback URL/signature configuration, staging delivery/retry behavior, and operational alerts still need owner/live-system evidence.
