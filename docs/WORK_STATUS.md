# Wasel — work status and remaining items (2026-12-06)

Nothing below has been compiled, linted, tested or run: edits were made with file access only.
Run `npm run type-check && npm run test:unit` before merging. Do NOT run `supabase db push`
from this checkout (see supabase/SUPABASE_BLOCKERS.md) — the migration goes through the DBA plan.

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
1. **Payouts (admin)** — `withdrawal_requests` table exists; there is NO admin handler or UI. Approving must debit the wallet atomically against the ledger (see migrations ledger_wallet_balance, wallet_runtime_contract, booking_money_flows). Needs a SECURITY DEFINER RPC with idempotency + reviewed by whoever owns the ledger.
2. **Driver verification review (admin)** — `handleAdminListPendingDrivers/ApproveDriver` exist but are gated by a runtime worker secret, so the browser cannot call them. Needs a permission-based endpoint (e.g. `drivers:approve`) in `rbac.ts` + OpenAPI contract update (`npm run test:contracts`), then a UI page.
3. **Driver matching / package operations** — no matching or dispatch code audited yet (`dispatchRide` exists in adminApi.ts only).
4. **Wasel Plus / loyalty** — `src/features/plus`, `src/services/movementMembership.ts` not yet audited; `movementMembership` has a 20261206000002 migration.
5. **Search & discovery** — `searchTrips` exists; corridors/popular not audited.
6. **Ratings / verification flows** — `ratingsService.submitTripReview` is used by LiveTripTracking; server side not audited.
7. **Email / push delivery** — `communication_deliveries` queue exists (`queueCommunicationDeliveries`); worker that sends them not audited.
8. **i18n** — hardcoded Arabic in `LiveTripTracking.tsx` should move to `tx()`.
9. **Design 10/10** — needs rendered screenshots (`npm run test:visual`).
