# Wasel 9+ Production Readiness Gates

This document is the release control record for Wasel. A checklist item is **not complete** because a design, script, or documentation page exists. It is complete only when the stated evidence is attached to the release or CI run.

## Current status

- [ ] Revoke and rotate every credential ever committed or shared outside its approved secret store.
- [ ] Rewrite Git history to remove secret-bearing blobs, coordinate the force-push, and require every contributor to re-clone or clean their local refs.
- [ ] Confirm the repository and all forks/caches no longer expose the old credentials; treat old values as compromised even after deletion.
- [ ] Run the full CI pipeline successfully on the release candidate.
- [ ] Run staging end-to-end tests for authentication, driver verification, ride booking, package booking, cancellation, payment, payout/reconciliation, and Arabic RTL.
- [ ] Complete an independent security review of Supabase RLS, Edge Function authorization, payment/webhook idempotency, storage access, and admin/operator privileges.
- [ ] Validate production backup restoration and rollback.
- [ ] Verify monitoring, alert routing, incident ownership, and support escalation.
- [ ] Complete release sign-off with evidence links and an explicit go/no-go decision.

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
