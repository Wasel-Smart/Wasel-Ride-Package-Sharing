# Wasel repository and production schema audit

**Audit date:** 2026-12-08  
**Branch:** `codex/repo-cleanup-2026-12-08`  
**Production project:** `abkppuprydocccriuitk`  
**Scope:** GitHub repository, CI workflows, and read-only Supabase inspection. No production database writes were performed.

## Verified repository fixes

- Restored the 14 migrations present in production history but missing from the repository.
- Removed the orphaned `wasel-before` gitlink.
- Quarantined two legacy migrations that conflict with the consolidated schema.
- Made regionalization policy creation repeatable.
- Corrected booking policy duplication and migration test references.
- Fixed mobile vehicle approval status being client-editable.
- Fixed HomeScreen trust-score handling and replaced stale dashboard tests.
- Aligned Expo SDK 55 native dependencies and corrected the Jest/Istanbul dependency conflict.
- Removed repository lint errors and fixed the RBAC build script.

## Migration history reconciliation

The production migration history contains 26 versions. The active repository migration directory contains 110 SQL files.

- **Remote-only migrations:** 0 after restoring the 14 missing production migration files.
- **Repository-only migrations:** 84 versions are not recorded in production migration history.

The 84 repository-only migrations must be classified as pending, superseded, or unsafe before any production `db push`. Do not bulk-apply them.

## Production schema gaps

Read-only checks found:

- 63 public tables.
- `movement_membership` is absent.
- `corridor_metrics` is absent.
- `referrals` is absent.
- `redeem_referral_code` is absent.
- The booking settlement RPCs expected by the application are absent.
- The repository's referral types and legacy referral migration do not match the canonical production user schema.

These are application/backend contract gaps, not merely generated-type issues.

## Security findings

Supabase currently reports:

- Critical: RLS disabled on `public.spatial_ref_sys`; anon and authenticated currently have SELECT, INSERT, UPDATE, and DELETE privileges, with no RLS policies.
- Additional PostGIS privilege/exposure warnings.
- Auth leaked-password protection disabled.
- GraphQL exposure warnings.

A read-only RLS hardening migration was prepared but could not be applied: the table is owned by `supabase_admin`, while the connected SQL executor is `postgres` and is not a member of the owner role. The attempted DDL failed before changing the table. The migration remains quarantined; extension ownership was not changed.

## CI findings

Verified in completed runs:

- Repository lint passed.
- RBAC audit: 86 passed, 0 failed.
- Static RLS checks passed.
- Edge Function bundle and Deno checks passed.
- Mobile type-check, lint, and unit tests passed.

Still blocking:

- TypeScript: missing `redeem_referral_code` contract.
- Root unit tests: tests pass, but coverage is approximately 31% statements, 23% branches, 27% functions, and 32% lines, below configured thresholds.
- Live local Supabase migration startup is being revalidated after the cutover changes.
- DB Drift workflow requires `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, and `SUPABASE_PROJECT_REF` GitHub Actions secrets.

## Repository size

GitHub reports a repository size of approximately 506 MB. The orphan gitlink was removed, but reducing historical Git object size requires a separate large-blob audit and coordinated history rewrite. No force-push or history rewrite was performed.

## Merge decision

**Do not merge this draft PR yet.** Resolve the missing backend contracts, migration-chain differences, coverage gate, and live migration validation first.
