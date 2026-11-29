# Stripe Webhook Setup

The Stripe webhook handler is live in `supabase/functions/make-server-0b1f4071/_handlers/webhooks.ts`.
It handles: `payment_intent.succeeded`, `payment_intent.payment_failed`, `checkout.session.completed`,
`customer.subscription.*`, `charge.dispute.*`, `charge.refund.*`.

## Step 1 — Get the webhook URL

Your webhook endpoint is:

```
https://<SUPABASE_PROJECT_REF>.supabase.co/functions/v1/make-server-0b1f4071/webhooks/stripe
```

Replace `<SUPABASE_PROJECT_REF>` with your Supabase project ref (visible in the dashboard URL).

## Step 2 — Register in Stripe Dashboard

1. Go to [Stripe Dashboard → Developers → Webhooks](https://dashboard.stripe.com/webhooks).
2. Click **Add endpoint**.
3. Paste the URL above.
4. Select these events:
   - `payment_intent.succeeded`
   - `payment_intent.payment_failed`
   - `checkout.session.completed`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `charge.dispute.created`
   - `charge.refunded`
5. Click **Add endpoint**.
6. Copy the **Signing secret** (`whsec_...`).

## Step 3 — Set the secret in Supabase

```bash
supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_<your_signing_secret> --project-ref <PROJECT_REF>
```

## Step 4 — Test

```bash
# Install Stripe CLI first: https://stripe.com/docs/stripe-cli
stripe listen --forward-to https://<SUPABASE_PROJECT_REF>.supabase.co/functions/v1/make-server-0b1f4071/webhooks/stripe
stripe trigger payment_intent.succeeded
```

The edge function will log `stripe webhook: handled payment_intent.succeeded` on success.

## Step 5 — Mark complete

Update `SECURITY_CHECKLIST.md` to mark the Stripe webhook items ✅.
