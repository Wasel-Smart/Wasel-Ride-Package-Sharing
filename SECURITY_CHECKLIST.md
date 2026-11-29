# Wasel Security Checklist

Pre-deployment gate. `production-preflight.mjs` reads this file and fails if any `❌` items remain.
Mark each item ✅ when confirmed complete, ⚠️ when in-progress or blocked.

## Credential Rotation (required before go-live)

| Item | Status | Notes |
|------|--------|-------|
| Supabase JWT secret rotated | ⚠️ | Rotate at: Supabase Dashboard → Project Settings → API → JWT Secret |
| Supabase anon + service_role keys rotated | ⚠️ | Supabase Dashboard → Project Settings → API → Roll Keys |
| Stripe secret key rotated | ⚠️ | Stripe Dashboard → Developers → API Keys → Roll secret key |
| Stripe webhook signing secret rotated | ⚠️ | Delete + recreate the webhook endpoint in Stripe Dashboard → Developers → Webhooks |
| Twilio auth token rotated | ⚠️ | console.twilio.com → Account → Auth Token |
| Resend API key rotated | ⚠️ | resend.com → API Keys |
| Any other keys from committed .env files | ⚠️ | See `docs/CREDENTIAL_ROTATION.md` |

> **Why:** `.env.production` and `.env.production.local` were previously committed to git
> history (now removed). Any credential present at that time is considered compromised.
> See migration `20261126015000_credential_rotation_required.sql` for the full checklist.

## Stripe Webhook Registration

| Item | Status | Notes |
|------|--------|-------|
| Stripe webhook URL registered | ⚠️ | See `docs/STRIPE_WEBHOOK_SETUP.md` |
| `STRIPE_WEBHOOK_SECRET` set in Supabase Edge secrets | ⚠️ | `supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_...` |
| Webhook tested with `stripe trigger payment_intent.succeeded` | ⚠️ | Requires Stripe CLI |

## Database

| Item | Status | Notes |
|------|--------|-------|
| All migrations applied to production Supabase project | ⚠️ | Run `npx supabase migration list --linked` to check |
| RLS coverage audit run (`supabase/tests/rls_coverage.sql`) | ⚠️ | Against reconciled staging/prod clone |
| Privilege audit run (`supabase/ops/audit_client_privileges.sql`) | ⚠️ | Against reconciled staging/prod clone |

## Operational

| Item | Status | Notes |
|------|--------|-------|
| Twilio account upgraded to paid (OTP SMS) | ⚠️ | Required to lift trial-account SMS restrictions |
| Sentry DSN configured in Vercel | ⚠️ | `VITE_SENTRY_DSN` environment variable |
| At least one live Stripe payment confirmed in staging | ⚠️ | Use test card `4242 4242 4242 4242` |

---

_Last updated: 2026-11-29. Update this file as each item is completed._
