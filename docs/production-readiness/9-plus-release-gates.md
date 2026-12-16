# Wasel 9+ Production Readiness Gates

This document is the release control record for Wasel. A checklist item is **not complete** because a design, script, or documentation page exists. It is complete only when the stated evidence is attached to the release or CI run.

## Current status

- [ ] Revoke and rotate every credential ever committed or shared outside its approved secret store.
- [ ] Rewrite Git history to remove secret-bearing blobs, coordinate the force-push, and require every contributor to re-clone or clean their local refs.
- [ ] Confirm the repository and all forks/caches no longer expose the old credentials; treat old values as compromised even after deletion.
- [ ] Run the full CI pipeline successfully on the release candidate.
- [ ] Run staging end-to-end tests for authentication, driver verification, ride booking, package booking, cancellation, payment, payout/reconciliation, and Arabic RTL.
- [ ] Reconcile and apply the ride-booking migrations on staging, then run `supabase/tests/ride_booking_reservation_hardening.sql` and capture successful output.
- [ ] Verify package route matching, concurrent slot claims, failed-assignment compensation, pickup/delivery code limits, staff override audit reasons, and cancellation/refund behavior in staging.
- [ ] Verify that riders can rate only a server-completed trip, can rate only its assigned driver, and cannot overwrite a previously submitted rating.
- [ ] Reconcile and apply the driver verification decision migration on staging, then run the SQL success/conflict/privilege/rollback test before enabling the review workflow in production.
- [ ] Complete an independent security review of Supabase RLS, Edge Function authorization, payment/webhook idempotency, storage access, and admin/operator privileges.
- [ ] Validate production backup restoration and rollback.
- [ ] Verify monitoring, alert routing, incident ownership, and support escalation.
- [ ] Complete release sign-off with evidence links and an explicit go/no-go decision.

### Latest local verification — 2026-12-14

Mobile wallet transfers now include a server-compatible idempotency key, and the API client retries a mutation only when that body key passes the backend format check (or a caller supplies the existing idempotency header). Invalid keys do not activate retries. Focused API/payment tests pass (26 tests across two suites), and mobile TypeScript passes. This only verifies client code locally; staging must confirm the transfer RPC deployment and retry behavior against the live service before release.

Driver verification decisions now use a service-role-only Postgres function that locks the run and commits run/check/driver/user/verification-record/audit changes together. Automated and human review share the transaction; the manual queue only exposes `needs_review` runs. A database behavior test covers successful approval, stale-state conflict, grants, and rollback after an injected write failure. The SQL test has not run because this workstation has neither Docker nor `psql`; apply only through the reconciled DBA/staging migration plan and attach the successful test output before release.

Post-ride reviews now require the database trip state to be `completed`, bind the rating to the rider's booking and assigned driver, and prevent changing an existing rating through repeated submissions. The policy test suite is local evidence only; staging must verify the booking relation, unique constraint, and end-to-end review sheet after the driver's completion transition.

Communications provider callbacks now preserve Twilio's intermediate `processing` state and protect terminal `delivered`/`failed`/`cancelled` rows from out-of-order callback downgrades. Focused mapping tests pass locally. Production still needs evidence that the delivery worker is scheduled, provider credentials and callback endpoints are correct, a staging send/retry/status round trip succeeds, and delivery failures alert an owner.

### Ride booking and package marketplace — 2026-12-17

Local source now requires an open trip, verified phone, and a non-self-booking passenger in the atomic reservation RPC; multi-seat reservations select a contiguous block within capacity and retain pickup/drop-off notes. A separate migration adds the `pending_driver` enum value before the function migration. The SQL behavior test is written but not executed because Docker's Linux engine is unavailable and `psql` is absent. Do not apply these migrations until the documented DBA reconciliation plan has reconciled the production history.

Package marketplace local evidence: the Deno Edge suite passes 27/27; `npm run edge:check` passes bundle self-containment and module graph checks for 17 functions, the deploy allowlist check, and Edge type checking with zero errors. The server constrains generic status transitions, requires staff override reasons, rate-limits delivery-code attempts, uses compare-and-set status updates, matches package/trip routes exactly, and compensates slot claims when assignment loses its race. Staging must still prove the database columns/RPC contract, worker retries, package cancellation/refunds, and sender/carrier handoff flows.

Live-trip UI locale data had several English entries containing Arabic text and duplicated Arabic labels/toasts embedded beside translated strings. Those are corrected through the locale chunk; the generated English and Arabic catalogs now have 2,212 matching keys, and the repository translation verifier passes. This is a source-level locale check only; visual Arabic RTL and English device checks remain part of staging/device validation.

## Credential incident handling

Credential rotation and history cleanup are separate tasks. Perform both:

1. Inventory exposed credentials by provider and environment without copying secret values into issues, logs, or this document.
2. Revoke the old credential at its issuer first where practical; create a least-privilege replacement and store it only in the provider/deployment secret manager.
3. Update staging, production, CI, scheduled jobs, webhook senders, and any mobile/backend integrations that consume the credential.
4. Test the new credential in a non-production environment, then verify production integration and delivery.
5. Remove secret-bearing files from the current tree and add appropriate ignore rules. Never commit a credential merely because it is expired or believed inactive.
6. Rewrite repository history using a reviewed `git filter-repo` or BFG procedure. Coordinate the force-push; protect the branch and notify all collaborators to discard old clones/branches.
7. Scan the rewritten repository and all branches/tags. Ask Git hosting support to purge cached sensitive blobs if they remain reachable through cached views.
8. Record provider, credential type, rotation date, verification result, and responsible owner. Do not record secret values.

**Do not perform a blind force-push from a web editor.** History rewriting requires a local full clone, a verified backup, coordination with collaborators, and a controlled force-push. This repository change cannot revoke external provider credentials or rewrite remote history by itself.

## Required CI and release gates

### Static and build validation

- Node version matches the repository's declared engine and lockfile.
- Clean install with the committed lockfile.
- Type-check, lint, production build, edge-function graph/type checks, mobile type/lint/build checks.
- Secret scanning and environment exposure validation.
- Dependency audit with triage of critical/high findings; exceptions must have an owner, rationale, expiry, and compensating control.

### Test strategy

- Unit tests for business rules, fares/commissions, package weight/seat limits, permissions, and state transitions.
- Integration tests for database constraints, RLS, Edge Functions, storage policies, and webhook processing.
- Contract tests for frontend-to-backend routes and external provider adapters.
- E2E tests in staging using test accounts and provider test credentials.
- Negative tests: wrong/expired OTP, unauthorized booking access, driver not approved, duplicate webhook, replayed request, payment failure, cancellation race, and invalid document upload.
- Coverage is a trend and risk signal, not a substitute for meaningful assertions. Raise thresholds after measuring the current baseline; enforce higher coverage on critical domain modules first.

### Staging journey matrix

| Journey | Required assertions |
|---|---|
| Sign-up / OTP | Request accepted; SMS delivery observable; valid code authenticates; invalid/expired code rejected; resend throttled |
| Driver verification | Upload private; status transitions audited; approval requires all required checks; rejected/escalated cases handled |
| Ride search / booking | Search contract works; price is server-calculated; seat capacity is atomic; user can only read own booking |
| Package booking | Weight/size constraints enforced server-side; sender/driver visibility scoped; status history is auditable |
| Payment | Amount/currency validated server-side; webhook signature verified; duplicate webhook is idempotent; failure and refund paths tested |
| Completion / payout | Completion requires valid state; commission calculation deterministic; payout reconciliation and failures visible |
| Arabic / English | RTL layout, Arabic content, forms, validation, and critical journeys pass on supported mobile/desktop viewports |

## Security acceptance criteria

- Every sensitive API action authenticates the caller and authorizes the specific resource, not only the role.
- RLS tests cover anon, authenticated owner, unrelated authenticated user, driver, operator, and admin roles as applicable.
- Service-role keys and provider secrets are server-only; no secret is bundled into web or mobile clients.
- Document and identity media use private storage, short-lived signed access, least-privilege policies, retention rules, and access audit events.
- Webhooks verify provider signatures, enforce replay/idempotency protection, and do not trust client-provided payment status.
- Rate limits are distributed/atomic for OTP, booking, uploads, and other abuse-prone endpoints.
- Security findings have severity, owner, due date, remediation evidence, and verified closure.

## Reliability and operations

- Structured logs include correlation IDs and safe domain identifiers; no OTP, access token, payment secret, or full identity document is logged.
- Monitor API error rate/latency, booking conversion/failure, OTP delivery, payment/webhook lag, queue retries/DLQ, and storage failures.
- Alerts have an owner and actionable runbook; test alert delivery before release.
- Verify database backup schedule, point-in-time recovery eligibility, and a successful restore drill.
- Test deployment rollback and database migration forward/backward compatibility where rollback is supported.
- Define actual service-level indicators from observed production traffic. Do not present target SLOs as achieved uptime.

## Architecture and API

- Keep the current architecture until measured scale or reliability data justifies splitting services.
- Keep Edge Function modules bounded and testable; avoid a single oversized handler.
- Maintain an OpenAPI contract for supported public endpoints and validate it against implementation in CI.
- Use transactional database operations for capacity, booking state, commission, and payment ledger changes.
- Use idempotency keys, bounded retries, exponential backoff, and dead-letter/reconciliation for asynchronous processing.
- Label Kubernetes manifests as a deployment option unless a verified live environment actually runs them.

## Release sign-off

A release is **GO** only when all critical security and functional gates are green, no unresolved critical/high vulnerability or authorization defect remains without a formally approved exception, staging E2E passes, restore/rollback procedures are verified, and the release owner records evidence.

| Gate | Evidence | Status |
|---|---|---|
| Credential rotation | Provider audit / test evidence | Not verified |
| Git history cleanup | Scan of all refs + coordinated rewrite record | Not verified |
| CI | Successful candidate commit workflow | Not verified |
| E2E | Staging report and test run | Not verified |
| RLS / authorization | Automated negative test report + review | Not verified |
| Payment integrity | Provider test-mode webhook/idempotency report | Not verified |
| Backup / restore | Restore drill record | Not verified |
| Observability | Alert test and dashboard review | Not verified |
| Go/no-go | Release owner approval | Not verified |

## Local verification commands

Run from a clean checkout using the supported Node version:

```sh
npm ci --legacy-peer-deps
npm run lint
npm run type-check
npm run test:unit -- --run --coverage
npm run build
npm run edge:sync && npm run edge:sync:check
npm run edge:graph
npm run edge:types
npm run check:routes
npm run secrets:check
npm run env:check
npm run verify:oauth
```

Run the repository's documented mobile checks from `mobile/` and execute staging E2E tests with provider test credentials. Commands above are the baseline; use the exact scripts currently present in `package.json` and CI if they have changed.

## Honest scoring rule

A 9+/10 rating requires independently verifiable evidence across security, core journey correctness, CI, reliability, and operations. Architecture diagrams, planned infrastructure, high feature count, or self-reported completion are not evidence of production readiness.

## Evidence snapshot — 2026-12-08

Local source checks now pass: web and mobile TypeScript checks, web lint (0 errors, 284 warnings), mobile lint, 3,257 web unit tests (23 skipped), 386 mobile tests, 46 contract tests, contract verification (6 checks), and mobile iOS/Android Expo exports. All 18 edge functions are self-contained; edge import resolution covers 93 files and Deno edge type checking reports 0 errors. Expo SDK 55 package alignment passes.

The migration reconciler reports 97 unique local migration versions and 107 warnings, including missing rollback scripts and destructive SQL that needs transaction review. A prior read-only comparison against the connected production project found 80 local migration versions absent remotely and 20 remote-only versions; migration deployment remains gated until the DBA reconciles the histories. A prior production security review also found open database privilege/RLS findings that require owner review and remediation. No production migration or deployment was run.

The mobile production dependency audit still reports 2 high and 23 moderate findings. npm's suggested Expo fix requires moving from SDK 55 to SDK 57, so that upgrade needs its own compatibility migration and device validation. Staging end-to-end flows, payment-provider test webhooks, backup restore, rollback, alert delivery, production credential rotation, and formal go/no-go evidence remain unverified. The Sentry export also reports missing organization/project configuration.

This snapshot demonstrates improved local build and code health; it does not establish production launch readiness or justify a 9+/10 score. Re-run these checks against the exact release candidate after the external gates are closed.

## Evidence snapshot — 2026-12-09

The mobile app has been advanced from Expo SDK 55 to SDK 58. Current mobile TypeScript and lint checks pass; all 35 Jest suites and 388 tests pass. Expo Doctor passes 20/20 checks, `expo install --check` reports dependencies up to date (with the documented `react-native` remote-metadata exclusion), and the repository's SDK alignment gate passes. EAS input excludes the incomplete checked-in native snapshots so EAS uses Continuous Native Generation from the app config. `expo export` successfully bundles both iOS and Android (1,826/1,829 modules; 6.4 MB JavaScript bundle per platform). The generated Android manifest merge passes after adding a config plugin for Expo/Firebase notification-color metadata. Local Gradle reaches dex packaging, but no APK is produced: the Reanimated C++/Ninja stage fails creating its nested `C_/Users/user/Wasel14.online/.../CSS/interpolation/transforms` output directory. The first attempt also hit low disk space; free space recovered and the later attempt passed dex, so disk exhaustion is not evidence of a successful native build. This Windows native-build failure needs a reproducible CI/EAS build or a resolved local toolchain issue. iOS native compilation and device validation remain unverified. The production dependency audit reports 0 critical, 0 high, and 6 moderate findings. The unmaintained geolocation bridge was removed; the tracking service now uses Expo Location with explicit foreground/background permission handling. `expo-system-ui` is installed at the SDK 58 compatible version.

After the shared-package change, the web workspace type-check passes for app, test, and API projects; the current changed-file lint check reports 0 errors and 11 warnings (the prior full lint reported 0 errors and 282 warnings); 199 unit-test files pass (3,252 tests, 23 skipped); 46 contract tests and all 6 contract checks pass. Current edge checks confirm all 18 functions are self-contained, 95 files of relative imports resolve, and Deno edge type checking reports 0 errors; all 24 Edge Function test suites pass.

The web production build passes. It emits a deferred 3D corridor scene chunk of 976 KB raw / 265 KB gzip, which triggers the bundler's large-chunk warning; the scene is loaded only after the user requests the interactive 3D view. A staged frontend integration initially introduced duplicate Supabase table type declarations; these were consolidated, and the current app, test, and API type-check passes. The full coverage run passes all tests but measures 30.86% statement coverage and 31.85% line coverage overall; critical flows need more focused coverage before a 9+ rating.

The current `npm run verify:ci` run passes type-checking, lint (0 errors, 282 warnings), coverage tests, route coverage (70/70 frontend paths), secret scanning, edge checks, migration reconciliation, and contract checks, then exits non-zero at observability configuration. Production `VITE_SENTRY_DSN`, `VITE_APP_INSIGHTS_CONNECTION_STRING`, and a Twilio webhook signing secret are not available to this checkout. The environment scanner also identifies live server credentials in ignored `.env` files under this OneDrive-synced checkout; values were not copied into this document or logs, but they must be rotated and moved to an approved secret store outside synced folders. CliQ settings are absent locally and need live provider configuration before any CliQ release test.

The movement-membership integration had client-writable credits/Plus fields and API operations that activated subscriptions and awarded points without verified payment/activity. Repository fixes now limit client SQL writes to route/streak preferences, block unverified membership/reward mutations, source Plus status from the server subscription record, route Plus enrollment through the existing Stripe Checkout flow, and remove unsupported price claims. The new database privilege assertion and the Edge Function policy tests still require execution against the local Supabase/Postgres stack; Docker is not installed on this workstation, so the local database test command cannot run here. The hosted production schema and any pre-existing membership rows remain unverified until the DBA applies this migration safely and audits the existing data.

Expo's remote version endpoint still recommends React Native 0.88.1, while the installed SDK package map and React Native release are at 0.88.2. The project explicitly excludes `react-native` from Expo's remote package check; the local package-map gate still verifies the declared SDK version. Revisit this exception when Expo's remote metadata catches up. The export warns that Sentry organization/project configuration is absent, so release artifact upload and source-map verification are not established.

Production migration history drift and database privilege/RLS findings remain open as recorded above. Native EAS builds, on-device permission/splash/payment validation, staging end-to-end journeys, payment-provider test webhooks, backup restore, rollback, alert delivery, production credential rotation, and formal go/no-go evidence remain unverified. The app is not yet at 9+/10 launch readiness.

### Verification-flow remediation update — 2026-12-09

The driver verification journey now routes phone OTP through the authenticated Trust Center service, blocks code entry until a challenge is sent, uses the shared six-digit OTP control for the Trust Center confirmation flow, and passes the entered code to the confirmation request. This repaired a broken integration where the OTP UI callback was disconnected from the old state value. The camera now switches between front/rear devices using component state, releases media tracks on change/unmount, cancels pending camera acquisition on unmount, and submits a captured image only after the user confirms it. Verification PII and uploaded files remain in memory instead of browser local storage; only safe early-step progress is restored. Submitted verification resumes from the server-reported state.

`npm run type-check` passes for app, test, and API projects. The web production build passes (4,155 modules), with the same deferred Corridor Globe chunk warning. The full web unit suite passes: 200 files, 3,254 tests passed, 23 skipped. Focused OTP component tests also pass (2/2). Error-level lint on the changed verification and Trust Center files is clear; existing complexity, line-count, hook, and non-null warnings remain. Locale generation now avoids rewriting unchanged JSON files and atomically replaces changed outputs to reduce transient write failures in synced checkouts.

These local results do not close the live release gates above. No production database, provider, or hosting configuration was changed or deployed in this pass.

### Windows Android native build follow-up — 2026-12-09

Android SDK 37 / NDK 27.1.12297006 is installed. An arm64 debug APK build was attempted through the local Gradle wrapper, but no APK was produced. The first all-ABI attempt exhausted the available disk during native library packaging. A subsequent arm64-only build with a temporary Reanimated CMake object-path limit compiled Reanimated and Worklets, then failed in Gesture Handler codegen because Ninja reported an object filename longer than 260 characters. Attempts to shorten the checkout through a directory junction and a `subst` drive did not help: Gradle and CMake canonicalized the React Native package paths back to `C:\Users\user\Wasel14.online`. Shared Gradle hooks also did not override the Kotlin DSL library module's generated CMake argument (its metadata continued to use `CMAKE_OBJECT_PATH_MAX=1024`). Experimental Android Gradle changes were removed from the working tree; no dependency files were left modified. The remaining local mobile gate is a reliable Windows native debug/release build, or an equivalent CI/EAS build, followed by artifact inspection and real-device smoke testing. Expo platform exports remain JavaScript bundle evidence only and do not close this native gate.

The mobile GitHub Actions job now installs the committed lockfile without repairing it in CI, runs the Expo SDK alignment check, then generates Android native files from app config and builds an arm64 debug APK. It verifies the application ID and retains the APK as a workflow artifact. CI action-major upgrades are not included here because the repository already has an open Dependabot pull request covering checkout, setup-node, and upload-artifact updates. YAML parsing, `git diff --check`, and the local SDK-alignment command pass. The workflow itself has not run in GitHub yet; its result and the artifact remain pending. This improves the repeatable build gate but does not establish release signing, iOS compilation, device behavior, or production readiness.

### Remote integration and deployment blockers — 2026-12-09

Read-only GitHub review confirms repository PR #322 ("Repository cleanup and CI remediation") is still open as a draft and must not be merged as-is. Its owner-authored blocker list reports an unimplemented `redeem_referral_code` function, absent `movement_membership` / `corridor_metrics` tables and settlement RPCs, 84 production migration-history versions requiring reconciliation, insufficient coverage (about 31% statements), and unresolved production RLS/privilege findings. Treat these as reported open gates until independently rechecked against the live project; do not apply migrations blindly. PR #322 also reports local DB validation and credential-backed drift CI as pending.

The PR's current combined GitHub status reports numerous failed Vercel deployments, with the deployment links indicating an account build-rate limit or deployment blocking; one Wasel deployment status is successful. Hosting cannot be made healthy by a repository-only change. A Vercel project owner must resolve plan/build limits and project authorization, then verify a fresh preview and production deployment. The Android workflow changes above also remain unrun on GitHub, so there is not yet a verified native Android artifact.

The Dependabot action-update PR #297 remains open and its current status likewise shows failed Vercel contexts. Its action updates are separate from this mobile-build work. Neither PR has been merged, and no production database or hosting configuration was changed in this pass.

### Mobile verification and eligibility fix — 2026-12-09

The mobile CI-equivalent local checks pass after these changes: Expo SDK alignment, TypeScript, ESLint with zero warnings allowed, and all 35 Jest suites / 394 tests. Overall mobile coverage measures 25.55% statements, 20.45% branches, 24.24% functions, and 26.01% lines. In particular, payment and ride lifecycle behavior is only partly covered; this remains a material launch-quality gap despite the green suite. The focused ride and payment service suites pass 30 tests.

`canRateRide` previously returned `true` when its eligibility API call threw, which could present a rating action as permitted during an outage. It now fails closed and returns `false`; the authoritative ratings endpoint must still enforce eligibility independently. Tests verify server-confirmed eligibility, network failure, empty IDs, and URL encoding. The rating route's live authorization behavior remains unverified. Wallet top-up, withdrawal, and transfer methods now reject non-finite amounts locally before sending requests; tests cover `NaN` for each flow. The server remains responsible for validating amount precision, limits, ownership, available balance, and transaction atomicity.

### Wallet top-up contract alignment — 2026-12-09

Web schemas/forms/controllers and the mobile service now use consistent wallet limits: top-ups JOD 1–2,000, withdrawals JOD 1–2,000, and transfers JOD 1–1,000. The Edge Function enforces the same bounds and uses one tested range-check helper. Web inputs disable invalid submissions and show min/max errors in English and Arabic. Top-up checkout also rejects non-JOD currency in web validation and the mobile service. The controller itself rejects non-finite or out-of-range top-ups before calling the API. This removes the former 200/500/2,000/10,000 JOD inconsistencies across clients. Root wallet/controller validator tests pass (139), the provider-isolated Edge Function suite passes (10), and all mobile tests pass (395 across 35 suites, including payment validation). Mobile coverage is 25.58% statements, 20.48% branches, 24.24% functions, and 26.04% lines; this remains a major quality gap. Root app/test/API and mobile type-checks pass, as do the web production build and mobile lint. Edge self-containment, module-graph, and Deno type checks pass (18 functions, 97 files, zero type errors). Repository lint reports zero errors and 299 warnings; targeted changed-file lint has zero errors and seven warnings, including existing large-component complexity and wallet-hook effect warnings. The build continues to warn about the deferred 976 KB raw 3D scene chunk. These are local checks; production provider settlement and live wallet ledger behavior still require staging validation.

### Wallet withdrawal operations gap — 2026-12-09

The local source now replaces the disconnected driver-payout screen with a real wallet-withdrawal finance queue. New requests reserve funds atomically against the active `wallets.balance` and `transactions` ledger, use per-user idempotency keys, and record lifecycle events. Finance list and transition routes require `payments:payout` and AAL2; legal transitions are serialized, rejection/confirmed failure refund once, and completion requires an external payout reference. Web and mobile users can see their request status. A SQL behavior test covers reserve/replay/approve/reject/fail/complete paths and RPC grants. However, this is not yet a verified production workflow: local Postgres tests could not run because Docker is unavailable, the new migration has not been applied due the known production migration-history drift, there is no live payout provider, and finance has not validated the manual send-and-reference procedure. Do not expose withdrawals in a release until a reconciled staging migration and the database test pass.

### Transactional email safety and signup welcome — 2026-12-09

Signup now queues a personalized welcome email only after Supabase returns a signed-in session; queue failure does not invalidate account creation, and the delivery endpoint receives the user's own auth context plus a stable idempotency key. Email templates now escape dynamic HTML fields and link attributes, and resource IDs are URL-encoded before being placed in paths. Text alternatives remove embedded style/script content and preserve line breaks. Auth and template unit tests pass (29 tests, including malicious-looking values), the app type-check passes, and focused lint is clean. Email delivery still depends on live communications configuration, confirmation-flow settings, provider deliverability, and staging verification.
