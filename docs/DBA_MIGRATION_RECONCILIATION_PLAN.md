# Wasel production database reconciliation plan

**Last inspected:** 2026-11-29  
**Production project:** `ztsuuvetsiufqzeabfbr`  
**Status:** <strong>BLOCKED — NO PRODUCTION DDL OR EDGE DEPLOYMENT AUTHORIZED</strong>

This document supersedes the 2026-11-09 manual migration instructions below the previous version. Do not use old instructions that apply individual migration files through `supabase db query --linked`. Production changes must follow the reviewed migration workflow.

## 1. Confirmed live state

Read-only inspection of the production project found:

- Project is active and healthy.
- `public` contains only `kv_store_0b1f4071`; the current relational application schema is not deployed.
- `phone_verification_private.rate_limits` and `phone_verification_private.verified_phones` exist.
- `auth.users` row count: 0 at inspection time.
- `public.kv_store_0b1f4071` row count: 0 at inspection time.
- Remote migration ledger contains five applied versions:
  - `20260714021551_create_kv_table_0b1f4071`
  - `20261120003817_secure_phone_verification_private_storage`
  - `20261120003829_enable_rls_phone_verification_private_tables`
  - `20261120004911_remove_duplicate_kv_store_index`
  - `20261129004437_restrict_legacy_kv_store_grants`
- The repository release branch now contains corresponding migration files for all five applied versions. This fixes the missing-remote-version-name mismatch, but does **not** prove that Supabase CLI accepts the older local migration versions that precede the first remote version.
- The production `make-server-0b1f4071` deployment is an older KV-backed implementation. The repository version is a newer relational runtime. Do not replace the deployed function until the relational schema has been applied and verified.
- A separate deployed `sms-verification` function is not currently represented in the repository source tree. The mobile client uses Supabase Auth `signInWithOtp()` / `verifyOtp()`; audit invocations before deprecating the separate function.

These findings are a point-in-time inspection, not a guarantee that no external system has data or dependencies.

## 2. Repository corrections in PR #260

The release branch includes:

- Repairs to migration replay issues found by CI.
- A safe legacy-table cutover that preserves incompatible legacy tables before canonical tables are created.
- Explicit service-role-only policies for the two legacy mobility tables and the KV table.
- The five production migration-history files listed above.
- A manual production deployment gate and a fail-closed credential rotation checklist.
- Updated active Supabase project references and CSP/OAuth configuration to the confirmed production project.

All changes are in GitHub PR #260. They have not been applied to production.

## 3. Mandatory validation before production

1. Complete a clean local `supabase start` / full migration replay. Resolve every migration, RLS, Edge Function, TypeScript, mobile, unit, E2E, and coverage failure.
2. Create a disposable Supabase development branch for migration rehearsal only after the project owner approves the hourly cost. Production data is not copied into development branches.
3. Run `supabase migration list --linked`, `supabase db push --linked --dry-run`, and `supabase db diff --linked` using the confirmed project ref and protected production credentials. The linked checks must not be skipped.
4. Take a provider-managed backup and a separate `pg_dump -Fc` backup. Verify the dump can be listed/restored. Rehearse restore and rollback before production changes.
5. Apply the complete migration sequence to the disposable branch, then run RLS, booking, payment-ledger, wallet-refund, OTP, and API contract tests against that branch.
6. Review data-preservation and FK behavior for every renamed legacy table. No legacy table may be dropped until an explicit migration and reconciliation of its records has been approved.
7. Confirm the canonical Edge Function source and the deployed function contract match. Deploy to staging and run authenticated smoke tests before production.
8. Obtain DBA and project-owner approval. Production deployment requires manual workflow dispatch and `WASEL_PRODUCTION_CUTOVER_APPROVED=true`; do not set that variable while any security checklist item remains open.

## 4. Rollback and preservation rules

- Do not run `supabase db push`, `supabase migration repair`, `supabase db query --linked`, or direct production DDL as a workaround for a failed dry-run.
- Do not mark old migrations as applied without executing their schema changes.
- Do not mark remote migrations as reverted while their objects remain in production.
- Preserve `kv_store_0b1f4071` and both private phone-verification tables.
- Keep old tables under explicit `legacy_*` names until records and foreign-key dependencies have been reconciled.
- Keep the existing deployed Edge Function in place until the relational schema and replacement function have both passed staging tests.
- Production backup, restore rehearsal, and rollback evidence are mandatory; none has been verified in this inspection.

## 5. External release blockers

- Rotate Supabase, Stripe, Twilio, CliQ, and any other credentials previously committed in historical environment files. Update all consumers, verify new values, then revoke old values.
- Configure protected GitHub secrets/variables and the correct Vercel project environment.
- Resolve Vercel rate-limit/account restrictions and remove duplicate GitHub integrations, retaining only the canonical production project and required preview project.
- Run a real OTP test using an operator-controlled phone number. The repository's manual script checks incorrect, correct, reused, and expired OTPs; it is not run automatically because it sends real SMS.
- Verify Stripe test-mode payments, signed webhook handling, duplicate event replay, refunds, and disputes.
- Verify CliQ with the contracted provider's signed sandbox callback and confirm amount units before enabling live payments.

**Production remains unchanged.** This plan is intentionally fail-closed until all evidence and approvals exist.
