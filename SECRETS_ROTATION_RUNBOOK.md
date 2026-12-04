# Secrets rotation runbook

Derived from `.env.production.template`. Contains **no secret values**; never paste values into
chat, tickets, or commits. Rotate in the order below (highest blast radius first). For each one:
**create the new credential -> deploy it -> verify -> revoke the old one.** Never revoke first.

Where a value lives after rotation:
- Edge functions: `supabase secrets set NAME=... --project-ref $SUPABASE_PROJECT_REF`
- Frontend build (only `VITE_*` public values): Vercel project env vars
- CI: GitHub Actions secrets
- Local dev: `.env.local` only, using a **test/sandbox** credential, never a live one

`.env.production` on a developer machine should hold placeholders only (see `.gitleaks.toml`).

## Tier 1 - rotate now (money / full data access)

| Secret | Where to rotate | Notes |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` (`sb_secret_...`) | Supabase Dashboard > Project Settings > API Keys | Bypasses RLS. Create a new secret key, update edge-function secrets, redeploy, then delete the old key. |
| `STRIPE_SECRET_KEY` (`sk_live_...`) | Stripe Dashboard > Developers > API keys > Roll key | Use the roll-with-expiry option to avoid downtime. |
| `STRIPE_WEBHOOK_SECRET` (`whsec_...`) | Stripe > Developers > Webhooks > endpoint > Roll secret | Update the edge secret before the old one expires. |
| `CLIQ_API_KEY`, `CLIQ_WEBHOOK_SECRET`, `CLIQ_MERCHANT_ID` | CliQ merchant portal / provider support | Ask the provider for a new key pair; `CLIQ_MERCHANT_ID` is an identifier, not a secret. |
| `AWS_SECRET_ACCESS_KEY` / `AWS_ACCESS_KEY_ID` | AWS IAM > user > Security credentials | Create a second key, switch, deactivate then delete the old one. Prefer a role with least privilege on the backup bucket only. |

## Tier 2 - rotate next (auth, messaging, abuse potential)

| Secret | Where to rotate |
|---|---|
| `SUPABASE_AUTH_GOOGLE_CLIENT_SECRET` | Google Cloud Console > Credentials > OAuth client (add a new secret, update Supabase Auth > Providers > Google, then disable the old one) |
| `SUPABASE_AUTH_FACEBOOK_CLIENT_SECRET` | Facebook for Developers > App settings > Basic > Reset app secret |
| `TWILIO_AUTH_TOKEN` | Twilio Console > Account > API keys & tokens (promote the secondary token, then retire the old) |
| `SEND_SMS_HOOK_SECRET` / `SUPABASE_AUTH_HOOK_SEND_SMS_SECRET` | Regenerate in Supabase Auth > Hooks; set the same value in the edge secret |
| `RESEND_API_KEY`, `SENDGRID_API_KEY` | Provider dashboard: create a new key, delete the old |
| `COMMUNICATION_WORKER_SECRET`, `COMMUNICATION_WEBHOOK_TOKEN`, `WASEL_INTERNAL_HEALTH_TOKEN` | Self-generated: `openssl rand -hex 32` each, set as edge secrets, redeploy workers |

## Tier 3 - tooling

`SENTRY_AUTH_TOKEN`, `NEW_RELIC_LICENSE_KEY`, `DATADOG_API_KEY` / `DATADOG_APP_KEY`,
`CLOUDFLARE_API_TOKEN`, `REDIS_PASSWORD`: regenerate in each provider, update CI / Vercel / edge secrets.

## Not secrets (no rotation needed)

`VITE_SUPABASE_ANON_KEY` / `VITE_SUPABASE_PUBLISHABLE_KEY` (public by design; protected by RLS),
`VITE_STRIPE_PUBLISHABLE_KEY`, `VITE_GOOGLE_CLIENT_ID`, `VITE_FACEBOOK_APP_ID`, `VITE_SENTRY_DSN`.
Restrict `VITE_GOOGLE_MAPS_API_KEY` by HTTP referrer and API in Google Cloud so it is safe to expose.

## After rotating

1. Verify nothing still uses the old values: `npm run secrets:check && npm run env:check`.
2. Redeploy edge functions (`npm run edge:sync` first) and the Vercel project.
3. Smoke-test: login (Google/Facebook/SMS), a Stripe test top-up flow, a webhook delivery, an email send.
4. Revoke the old credentials. Record date + owner for each rotation (do not record values).
5. Scan history for leaks: `gitleaks detect --source . --redact` (and `trufflehog git file://. --only-verified`).
   Anything found there must be treated as compromised even if already rotated elsewhere.

## Keep it from recurring

- Store production secrets only in Vercel / Supabase / GitHub secret managers; review
  `npm run secrets:move-offsite` before running it (it exists for this purpose).
- Keep `.git` hooks (husky) running gitleaks pre-commit.
- Rotate Tier 1 on a schedule (e.g. every 90 days) and immediately when a laptop, folder share or
  contractor account changes.
