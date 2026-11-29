# Incremental Release Guide

## Overview

Wasel uses semantic versioning with automated releases. Every push to `master` triggers quality checks and can automatically create a new release.

## Semantic Versioning

- **Patch** (1.0.x): Bug fixes, minor changes
- **Minor** (1.x.0): New features, backward compatible
- **Major** (x.0.0): Breaking changes

## Commit Convention

Commits determine the version bump:

```bash
# Patch release (1.0.0 → 1.0.1)
fix: resolve authentication timeout
chore: update dependencies

# Minor release (1.0.0 → 1.1.0)
feat: add package tracking
feature: implement real-time notifications

# Major release (1.0.0 → 2.0.0)
feat!: redesign authentication flow
feat: new API with BREAKING CHANGE in body
```

## Automated Release (Recommended)

Push to master and let GitHub Actions handle it:

```bash
git add .
git commit -m "feat: add driver rating system"
git push origin master
```

The workflow will:
1. Run quality checks
2. Determine version bump from commit message
3. Update package.json and CHANGELOG.md
4. Create git tag and GitHub release
5. Trigger Vercel deployment

## Manual Release

For explicit control:

```bash
# Auto-detect version bump
npm run release

# Specific version bump
npm run release:patch   # 1.0.0 → 1.0.1
npm run release:minor   # 1.0.0 → 1.1.0
npm run release:major   # 1.0.0 → 2.0.0
```

## Manual Workflow Trigger

Use GitHub Actions UI:
1. Go to Actions → Release workflow
2. Click "Run workflow"
3. Select version bump type
4. Click "Run workflow"

## Release Checklist

Before releasing:

- [ ] All tests pass locally: `npm run verify`
- [ ] Working directory is clean: `git status`
- [ ] On master branch: `git branch`
- [ ] Latest changes pulled: `git pull`
- [ ] Environment variables documented in `.env.example`
- [ ] Breaking changes documented in commit message

## Deployment Flow

The deployment workflow (`.github/workflows/deploy.yml`) runs verification first,
then applies database migrations and deploys the Supabase functions before it
deploys the Vercel frontend. Pushes to `main` or `master` target production and
must pass the GitHub `production` environment reviewer gate. Pull requests only
create Vercel previews.

Use **Actions → Deploy → Run workflow** to deploy staging. The workflow selects
the staging Supabase credentials and project ref and fails closed if any are
missing; it must never share production database credentials. Configure these
GitHub environment values before using staging:

| GitHub environment | Required values |
| --- | --- |
| `production` | Secrets `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`; variable `PRODUCTION_URL` |
| `staging` | Secrets `SUPABASE_STAGING_ACCESS_TOKEN`, `SUPABASE_STAGING_DB_PASSWORD`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`; variables `SUPABASE_STAGING_PROJECT_REF`, `STAGING_URL` |

The project ref for production is currently `ztsuuvetsiufqzeabfbr` in the
workflow. Keep production reviewers enabled. The workflow pins Supabase CLI
`2.122.1` because this repository's deployment commands use v2 semantics.

Database migrations run automatically after the environment gate. Review the
migration diff and run the database/RLS checks in staging before approving a
production deployment. Database rollback is a forward corrective migration;
do not force-push an older application commit over the protected branch. For a
frontend or function regression, redeploy the previous known-good Vercel build
or function source, then apply a reviewed database correction if needed.

## Rollback

For a frontend regression, use Vercel's dashboard to restore the previous known-good
deployment. Keep the protected Git branch history intact. The current workflow does
not provide an automatic Supabase rollback: migrations are forward-only in
production, so prepare and review a corrective migration for database changes.
Do not delete or rewrite an already-applied migration, run `db reset` against a
hosted project, or force-push a release tag over `main`/`master`.

## Version History

View all releases:
- GitHub: https://github.com/Wasel-Smart/Wasel-Ride-Package-Sharing/releases
- Tags: `git tag -l`
- Changelog: [CHANGELOG.md](../CHANGELOG.md)

## Hotfix Process

For urgent production fixes:

```bash
# Create hotfix branch from production tag
git checkout -b hotfix/critical-fix v1.2.3

# Make fix
git commit -m "fix: resolve critical payment issue"

# Merge to master
git checkout master
git merge hotfix/critical-fix

# Release
npm run release:patch

# Clean up
git branch -d hotfix/critical-fix
```

## Pre-release Versions

For beta/alpha releases:

```bash
npm version prerelease --preid=beta
git push origin master --tags
```

## Environment-Specific Releases

- **Pull requests**: Vercel preview only; no Supabase changes.
- **Staging**: Manual workflow dispatch with the `staging` environment.
- **Production**: Push to `main` or `master`, gated by the protected `production` environment.

## Monitoring Releases

Track deployment status:
- Vercel Dashboard: https://vercel.com/dashboard
- GitHub Actions: Repository → Actions tab
- Sentry: Monitor error rates post-release

## Release Notes

Automatically generated from commits. Enhance with:

```bash
# Edit CHANGELOG.md before release
# Add manual notes under version heading
```

## Troubleshooting

**Release workflow fails:**
- Check CI logs in GitHub Actions
- Ensure GITHUB_TOKEN has write permissions
- Verify no uncommitted changes

**Version conflict:**
- Pull latest: `git pull --rebase`
- Resolve conflicts in package.json
- Continue: `git rebase --continue`

**Vercel deployment fails:**
- Check Vercel dashboard logs
- Verify environment variables
- Review build command output
