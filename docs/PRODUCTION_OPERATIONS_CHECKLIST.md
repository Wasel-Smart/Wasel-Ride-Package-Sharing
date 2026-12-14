# Wasel Production Operations Checklist

**Purpose:** Step-by-step gate every production deployment and confirm the platform is fully operational.  
**Owner:** On-call engineer  
**Last updated:** 2026-10

---

## Pre-Deployment Gate (run before every production push)

```bash
# 1. Full CI verification
npm run verify:ci

# 2. Production pre-flight (env vars, security flags, edge config)
npm run preflight:strict

# 3. Live integration probes (Supabase, edge function, Stripe, Sentry, App Insights)
npm run verify:live-integrations

# 4. Build
npm run build

# 5. Deploy edge functions first (backend before frontend)
npm run edge:deploy

# Or run everything in one gated command:
npm run deploy:production
```

---

## Credential Rotation Status

All items below must be ✅ before go-live. See `SECURITY_CHECKLIST.md` for provider links.

| Credential | Status | Action |
|---|---|---|
| Stripe secret key | ❌ | Rotate at dashboard.stripe.com/apikeys |
| Stripe webhook secret | ❌ | Rotate at dashboard.stripe.com/webhooks |
| Twilio auth token | ❌ | Rotate at console.twilio.com |
| Resend API key | ❌ | Rotate at resend.com/api-keys |
| SendGrid API key | ❌ | Rotate at app.sendgrid.com/settings/api_keys |
| Supabase service role key | ❌ | Rotate at Supabase Dashboard → Settings → API |
| Google OAuth client secret | ❌ | Reset at console.cloud.google.com/apis/credentials |
| Facebook OAuth app secret | ❌ | Reset at developers.facebook.com |
| COMMUNICATION_WORKER_SECRET | ❌ | `openssl rand -hex 32` → set in Vercel + Supabase secrets |
| COMMUNICATION_WEBHOOK_TOKEN | ❌ | `openssl rand -hex 32` → set in Vercel + Supabase secrets |
| Vercel OIDC token | ❌ | Revoke at vercel.com/account/tokens |
| Google service account key | ❌ | Delete key in Cloud Console + `git filter-repo` to purge history |

---

## Vercel Environment Variables (must be set before deploy)

Go to: **Vercel Dashboard → Project → Settings → Environment Variables**

### Required (deployment fails without these)
```
VITE_SUPABASE_URL
VITE_SUPABASE_ANON_KEY
VITE_SUPABASE_PUBLISHABLE_KEY
VITE_EDGE_FUNCTION_NAME=make-server-0b1f4071
VITE_APP_URL=https://www.wasel14.online
VITE_STRIPE_PUBLISHABLE_KEY=pk_live_...
VITE_SENTRY_DSN=https://...@....ingest.sentry.io/...
VITE_APP_INSIGHTS_CONNECTION_STRING=InstrumentationKey=...
```

### Server-only (never VITE_ prefixed)
```
STRIPE_SECRET_KEY=sk_live_...
STRIPE_WEBHOOK_SECRET=whsec_...
SUPABASE_SERVICE_ROLE_KEY=...
COMMUNICATION_WORKER_SECRET=<64-char hex>
COMMUNICATION_WEBHOOK_TOKEN=<64-char hex>
RESEND_API_KEY=re_live_...
TWILIO_ACCOUNT_SID=AC...
TWILIO_API_KEY_SID=SK...
TWILIO_API_KEY_SECRET=...
TWILIO_AUTH_TOKEN=...
TWILIO_VERIFY_SERVICE_SID=VA...
TWILIO_MESSAGING_SERVICE_SID=MG...
TWILIO_WEBHOOK_PUBLIC_URL=https://abkppuprydocccriuitk.supabase.co/functions/v1/webhooks/communications/webhooks/twilio
PHONE_OTP_DEV_MODE=false
CLIQ_API_KEY=...
CLIQ_WEBHOOK_SECRET=...
```

### Supabase Edge Function Secrets
Go to: **Supabase Dashboard → Project → Edge Functions → Secrets**
```
STRIPE_SECRET_KEY
STRIPE_WEBHOOK_SECRET
RESEND_API_KEY
RESEND_FROM_EMAIL=Wasel <notifications@wasel14.online>
TWILIO_ACCOUNT_SID
TWILIO_API_KEY_SID
TWILIO_API_KEY_SECRET
TWILIO_AUTH_TOKEN
TWILIO_VERIFY_SERVICE_SID
TWILIO_MESSAGING_SERVICE_SID
TWILIO_SMS_FROM (only if no Messaging Service is configured)
TWILIO_WHATSAPP_FROM (optional)
TWILIO_WEBHOOK_PUBLIC_URL
PHONE_OTP_DEV_MODE=false
COMMUNICATION_WORKER_SECRET
SUPABASE_SERVICE_ROLE_KEY
CLIQ_API_KEY
CLIQ_WEBHOOK_SECRET
```

---

## Webhook Endpoint Verification

### Stripe
1. Go to [dashboard.stripe.com/webhooks](https://dashboard.stripe.com/webhooks)
2. Endpoint must be: `https://abkppuprydocccriuitk.supabase.co/functions/v1/webhooks/payments/webhooks/stripe`
3. Send test event: `payment_intent.succeeded` → must return 200
4. Point Stripe callbacks to `/functions/v1/webhooks/payments/webhooks/stripe`. The legacy `stripe-payments-v2` function now returns 410 for every route.

### Twilio
- Status callback URL: `https://abkppuprydocccriuitk.supabase.co/functions/v1/webhooks/communications/webhooks/twilio`
- REST API calls use the Standard API Key SID/Secret pair; keep the Account Auth Token for `X-Twilio-Signature` validation.
- `TWILIO_WEBHOOK_PUBLIC_URL` must equal the callback URL above.
- `TWILIO_WEBHOOK_SIGNING_SECRET` is a deprecated compatibility alias only: if set, it must exactly equal `TWILIO_AUTH_TOKEN`. Do not generate a separate secret.
- Keep `PHONE_OTP_DEV_MODE=false` in production.

Before enabling production traffic, run `npm run verify:twilio` from the repository with the external secrets directory loaded. It must verify the Account, API Key, Verify Service, Messaging Service, fallback sender, callback URL, and production dev-mode flag without printing credential values.

### Resend
- Webhook URL: `https://abkppuprydocccriuitk.supabase.co/functions/v1/webhooks/communications/webhooks/resend`
- Set `RESEND_WEBHOOK_SIGNING_SECRET`; do not use a query-string token.

---

## Post-Deployment Verification

```bash
# 1. Health check
curl https://abkppuprydocccriuitk.supabase.co/functions/v1/make-server-0b1f4071/health

# Expected response:
# { "status": "ok", "broker": { "outboxPending": 0, "deadLetterCount": 0 }, ... }

# 2. Verify Stripe webhook
stripe trigger checkout.session.completed
# Must return 200 (not 401)

# 3. Verify canonical URL redirects
curl -I https://wasel14.online
# Must redirect to https://www.wasel14.online (301/302)

# 4. Verify Sentry is receiving events
# Go to sentry.io → Your project → Issues → Production
# Should see events within minutes of first user session

# 5. Verify App Insights
# Go to Azure Portal → Application Insights → Live Metrics
# Should show active sessions after first page load
```

---

## Git History Hygiene (one-time, required before public repo)

```bash
# Check if .env files were ever committed
git log --all --full-history -- .env
git log --all --full-history -- .env.local
git log --all --full-history -- .env.production

# If any commits appear, purge with git-filter-repo:
pip install git-filter-repo
git filter-repo --invert-paths --path .env --path .env.local --path .env.production

# Verify the Google service account key is gone from history:
git log --all --full-history -- docs/wasel-planning-with-ai.json
# Should return nothing

# Force push after history rewrite (coordinate with team):
git push --force-with-lease origin main

# Enable GitHub secret scanning + push protection:
# GitHub → Settings → Security → Secret scanning → Enable
# GitHub → Settings → Security → Push protection → Enable
```

---

## Observability Activation Checklist

- [ ] `VITE_SENTRY_DSN` set in Vercel → Sentry receives production errors
- [ ] `VITE_APP_INSIGHTS_CONNECTION_STRING` set in Vercel → Azure metrics active
- [ ] `VITE_OTEL_EXPORTER_OTLP_ENDPOINT` set (optional) → distributed tracing export
- [ ] Grafana dashboard imported from `.github/workflows/grafana-dashboard-wasel-overview.json`
- [ ] Alert thresholds configured per `docs/observability.md`
- [ ] DLQ depth alert: notify when `broker.deadLetterCount > 10`
- [ ] Uptime monitor on `GET /v1/health` (60s interval)

---

## Canonical URL Fix

The apex domain (`wasel14.online`) and www (`www.wasel14.online`) must redirect to one canonical host.

Current state: `VITE_APP_URL=https://www.wasel14.online` (www is canonical).

In Vercel → Project → Settings → Domains:
- Add `wasel14.online` → set redirect to `www.wasel14.online` (301)
- Primary domain: `www.wasel14.online`

In Supabase → Authentication → URL Configuration:
- Site URL: `https://www.wasel14.online`
- Redirect URLs: `https://www.wasel14.online/app/auth/callback`

---

## OneDrive Sync — Move Secrets Outside Sync Tree

Real `.env` files must not live inside an OneDrive-synced folder.

```powershell
# Create external secrets directory
mkdir $env:USERPROFILE\.wasel-secrets

# Move real env files there
Move-Item C:\Users\user\Wasel14.online\.env.local $env:USERPROFILE\.wasel-secrets\
Move-Item C:\Users\user\Wasel14.online\.env.production $env:USERPROFILE\.wasel-secrets\

# Set WASEL_ENV_DIR so Vite loads from there
$env:WASEL_ENV_DIR = "$env:USERPROFILE\.wasel-secrets"

# Add to Windows environment permanently
[System.Environment]::SetEnvironmentVariable('WASEL_ENV_DIR', "$env:USERPROFILE\.wasel-secrets", 'User')
```

---

## SLO Targets (from `docs/reliability-slos.md`)

| Service | Availability | Latency |
|---|---|---|
| API gateway | 99.9% | p95 < 250ms |
| Identity | 99.95% | p95 < 200ms |
| Ride matching | 99.9% | p95 < 700ms |
| Package delivery | 99.9% | p95 < 400ms, freshness < 5s |
| Payment service | 99.95% | p95 < 350ms |
| Notification worker | 99.9% | freshness < 2s |

Alert when error budget burn rate > 2× for 2 consecutive hours.
