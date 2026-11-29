# Wasel Release and Deployment Guide

## Release versioning

Wasel uses semantic versioning. Commit messages determine the release bump:

- **Patch**: fixes and maintenance
- **Minor**: backward-compatible features
- **Major**: breaking changes

Pushes to the protected `master` branch run quality checks and the automated GitHub release workflow. Creating a GitHub release does **not** deploy production.

## Validation before merge

Run locally:

```bash
npm ci --legacy-peer-deps
npm run verify
npm run build
```

The pull request must also pass GitHub CI, including TypeScript, lint, unit tests and coverage, mobile checks, Edge Function bundle/type checks, Deno tests, RLS static and local-database checks, OAuth configuration, route contracts, and E2E smoke tests.

The DB Drift check is not authoritative when linked production credentials are unavailable. A skipped linked check is not a production pass.

## Deployment policy

Production deployment is intentionally **manual only**. A push to `master` does not run production database migrations, deploy Edge Functions, or publish a Vercel production build.

The deployment workflow supports explicit staging or production dispatch:

- **Staging** requires a separate staging Supabase project, its own credentials, a Vercel project, and a staging URL. No persistent staging branch was present at the last inspection.
- **Production** requires all of the following:
  - GitHub variable `WASEL_PRODUCTION_CUTOVER_APPROVED=true`, set only after DBA and project-owner sign-off.
  - All items in `SECURITY_CHECKLIST.md` closed with evidence.
  - Strict production observability and Twilio webhook-signing configuration.
  - A successful linked Supabase migration dry-run and empty schema diff.
  - Verified backup, restore rehearsal, and rollback plan.
  - Successful local migration replay and staging integration tests.

The workflow pins the confirmed production Supabase project ref: `ztsuuvetsiufqzeabfbr`. It cancels superseded preview builds to avoid wasting Vercel build quota.

## Required GitHub environment configuration

The production deployment environment requires:

| Type | Names |
|---|---|
| Secrets | `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `VITE_SENTRY_DSN`, `VITE_APP_INSIGHTS_CONNECTION_STRING`, `TWILIO_AUTH_TOKEN`, `TWILIO_WEBHOOK_SIGNING_SECRET` |
| Variables | `PRODUCTION_URL`, `WASEL_PRODUCTION_CUTOVER_APPROVED` |

The separate production-readiness workflow also requires provider credentials for Google/Facebook OAuth, Stripe, Twilio, communications, and CliQ. See `.github/workflows/production-readiness.yml` for the full mapping. Do not copy secret values into source files or pull requests.

## Current deployment limitation

The repository is currently connected to 18 Vercel projects. Their GitHub checks are failing with Vercel build-rate-limit/account restrictions. Keep only the canonical production project and the required preview project connected to this repository, and resolve the Vercel account quota before expecting a successful preview or production deployment.

## Rollback

- Frontend: restore the last known-good Vercel deployment.
- Edge Functions: redeploy the last known-good, version-controlled function source only after confirming database compatibility.
- Database: migrations are forward-only. Use a reviewed corrective migration; do not run `db reset`, mark migrations applied without executing them, or force-push an older schema over production.
- Verify a current backup and restore rehearsal before any production DDL. The current workflow does not provide an automatic Supabase rollback.

## Current release status

Production is **not release-ready**. The live database still lacks the relational schema expected by the current application runtime; the deployed main Edge Function is an older KV-backed implementation; credentials previously committed in historical environment files still require provider-side rotation; real OTP and payment-provider tests remain outstanding. See `docs/DBA_MIGRATION_RECONCILIATION_PLAN.md` and `SECURITY_CHECKLIST.md`.
