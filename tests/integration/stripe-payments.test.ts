/**
 * Stripe Integration Tests
 *
 * These tests run against Stripe TEST mode.
 * Set STRIPE_SECRET_KEY=sk_test_... in .env.test before running.
 *
 * Run individually:
 *   npx vitest run tests/integration/stripe-payments.test.ts
 *
 * They are skipped when STRIPE_SECRET_KEY is absent (CI without credentials).
 */

import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll } from 'vitest';

const STRIPE_KEY = process.env.STRIPE_SECRET_KEY ?? '';
const HAS_STRIPE = STRIPE_KEY.startsWith('sk_test_');

type StripeClient = {
  paymentIntents: {
    create(params: Record<string, unknown>): Promise<{ id: string; amount: number; currency: string; status: string }>;
    retrieve(id: string): Promise<{ id: string; amount: number }>;
    cancel(id: string): Promise<{ status: string }>;
  };
  refunds: {
    create(params: { payment_intent: string; amount: number }): Promise<{ status: string; amount: number; payment_intent: string }>;
  };
};
type StripeConstructor = new (key: string, options: { apiVersion: string }) => StripeClient;

// Resolve the optional SDK at runtime so CI can run the non-credentialed suite
// without installing a package that is only needed for live Stripe test mode.
const require = createRequire(import.meta.url);
let Stripe: StripeConstructor | null = null;

beforeAll(() => {
  if (!HAS_STRIPE) { return; }
  try {
    const loaded = require('stripe') as StripeConstructor | { default?: StripeConstructor };
    Stripe = typeof loaded === 'function' ? loaded : loaded.default ?? null;
    if (!Stripe) { throw new Error('Stripe SDK did not export a constructor'); }
  } catch (error) {
    throw new Error('STRIPE_SECRET_KEY is set but the Stripe SDK is unavailable.', { cause: error });
  }
});

describe.skipIf(!HAS_STRIPE)('Stripe — payment intents (test mode)', () => {
  it('creates a payment intent in JOD', async () => {
    if (!Stripe) { return; }
    const stripe = new Stripe(STRIPE_KEY, { apiVersion: '2024-11-20.acacia' });

    const intent = await stripe.paymentIntents.create({
      amount: 1500,          // 15.000 JOD in fils
      currency: 'jod',
      metadata: { test: 'wasel-ci' },
    });

    expect(intent.id).toMatch(/^pi_/);
    expect(intent.amount).toBe(1500);
    expect(intent.currency).toBe('jod');
    expect(intent.status).toBe('requires_payment_method');
  });

  it('confirms a payment intent with a test card', async () => {
    if (!Stripe) { return; }
    const stripe = new Stripe(STRIPE_KEY, { apiVersion: '2024-11-20.acacia' });

    const intent = await stripe.paymentIntents.create({
      amount: 2000,
      currency: 'jod',
      payment_method: 'pm_card_visa',
      confirm: true,
      automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
    });

    expect(intent.status).toBe('succeeded');
  });

  it('creates and retrieves a refund', async () => {
    if (!Stripe) { return; }
    const stripe = new Stripe(STRIPE_KEY, { apiVersion: '2024-11-20.acacia' });

    // Create a succeeded payment first
    const intent = await stripe.paymentIntents.create({
      amount: 1000,
      currency: 'jod',
      payment_method: 'pm_card_visa',
      confirm: true,
      automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
    });

    const refund = await stripe.refunds.create({
      payment_intent: intent.id,
      amount: 1000,
    });

    expect(refund.status).toBe('succeeded');
    expect(refund.amount).toBe(1000);
    expect(refund.payment_intent).toBe(intent.id);
  });

  it('retrieves a payment intent by ID', async () => {
    if (!Stripe) { return; }
    const stripe = new Stripe(STRIPE_KEY, { apiVersion: '2024-11-20.acacia' });

    const created = await stripe.paymentIntents.create({
      amount: 500,
      currency: 'jod',
    });

    const retrieved = await stripe.paymentIntents.retrieve(created.id);
    expect(retrieved.id).toBe(created.id);
    expect(retrieved.amount).toBe(500);
  });

  it('cancels a payment intent that has not been confirmed', async () => {
    if (!Stripe) { return; }
    const stripe = new Stripe(STRIPE_KEY, { apiVersion: '2024-11-20.acacia' });

    const intent = await stripe.paymentIntents.create({
      amount: 750,
      currency: 'jod',
    });

    const cancelled = await stripe.paymentIntents.cancel(intent.id);
    expect(cancelled.status).toBe('canceled');
  });
});

describe('Stripe — skipped when no credentials', () => {
  it('skips all Stripe tests in CI without sk_test_ key', () => {
    // This test always passes — it documents the skip condition.
    if (!HAS_STRIPE) {
      expect(true).toBe(true);
    }
  });
});
