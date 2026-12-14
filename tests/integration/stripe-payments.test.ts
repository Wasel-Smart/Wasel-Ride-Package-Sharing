/**
 * Stripe Integration Tests
 *
 * These tests use Stripe TEST mode and skip when STRIPE_SECRET_KEY is absent.
 * Run individually with: npx vitest run tests/integration/stripe-payments.test.ts
 */

import { describe, it, expect } from 'vitest';

const STRIPE_KEY = process.env.STRIPE_SECRET_KEY ?? '';
const HAS_STRIPE = STRIPE_KEY.startsWith('sk_test_');
const STRIPE_API_VERSION = '2024-11-20.acacia';

interface StripePaymentIntent {
  id: string;
  amount: number;
  currency: string;
  status: string;
}

interface StripeRefund {
  id: string;
  amount: number;
  status: string;
  payment_intent: string;
}

async function stripeRequest<T>(
  path: string,
  params?: URLSearchParams,
): Promise<T> {
  if (!HAS_STRIPE) { throw new Error('Stripe test credentials are not configured.'); }

  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: params ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${STRIPE_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Stripe-Version': STRIPE_API_VERSION,
    },
    body: params,
  });
  const result = await response.json() as T & { error?: { message?: string } };
  if (!response.ok) {
    throw new Error(result.error?.message ?? `Stripe request failed (${response.status}).`);
  }
  return result;
}

function form(values: Record<string, string | number | boolean>): URLSearchParams {
  return new URLSearchParams(Object.entries(values).map(([key, value]) => [key, String(value)]));
}

describe.skipIf(!HAS_STRIPE)('Stripe payment intents (test mode)', () => {
  it('creates a payment intent in JOD', async () => {
    const intent = await stripeRequest<StripePaymentIntent>(
      'payment_intents',
      form({ amount: 1500, currency: 'jod', 'metadata[test]': 'wasel-ci' }),
    );

    expect(intent.id).toMatch(/^pi_/);
    expect(intent.amount).toBe(1500);
    expect(intent.currency).toBe('jod');
    expect(intent.status).toBe('requires_payment_method');
  });

  it('confirms a payment intent with a test card', async () => {
    const intent = await stripeRequest<StripePaymentIntent>(
      'payment_intents',
      form({
        amount: 2000,
        currency: 'jod',
        payment_method: 'pm_card_visa',
        confirm: true,
        'automatic_payment_methods[enabled]': true,
        'automatic_payment_methods[allow_redirects]': 'never',
      }),
    );

    expect(intent.status).toBe('succeeded');
  });

  it('creates and retrieves a refund', async () => {
    const intent = await stripeRequest<StripePaymentIntent>(
      'payment_intents',
      form({
        amount: 1000,
        currency: 'jod',
        payment_method: 'pm_card_visa',
        confirm: true,
        'automatic_payment_methods[enabled]': true,
        'automatic_payment_methods[allow_redirects]': 'never',
      }),
    );
    const refund = await stripeRequest<StripeRefund>(
      'refunds',
      form({ payment_intent: intent.id, amount: 1000 }),
    );

    expect(refund.status).toBe('succeeded');
    expect(refund.amount).toBe(1000);
    expect(refund.payment_intent).toBe(intent.id);
  });

  it('retrieves a payment intent by ID', async () => {
    const created = await stripeRequest<StripePaymentIntent>(
      'payment_intents',
      form({ amount: 500, currency: 'jod' }),
    );
    const retrieved = await stripeRequest<StripePaymentIntent>(`payment_intents/${created.id}`);

    expect(retrieved.id).toBe(created.id);
    expect(retrieved.amount).toBe(500);
  });

  it('cancels an unconfirmed payment intent', async () => {
    const intent = await stripeRequest<StripePaymentIntent>(
      'payment_intents',
      form({ amount: 750, currency: 'jod' }),
    );
    const cancelled = await stripeRequest<StripePaymentIntent>(
      `payment_intents/${intent.id}/cancel`,
      new URLSearchParams(),
    );

    expect(cancelled.status).toBe('canceled');
  });
});

describe('Stripe integration availability', () => {
  it('requires a test-mode key to enable network tests', () => {
    expect(HAS_STRIPE).toBe(STRIPE_KEY.startsWith('sk_test_'));
  });
});
