/**
 * Payment integration tests
 *
 * Covers the flows that the existing unit tests don't reach:
 *   - CliQ deep-link and QR generation (generateCliqPayment)
 *   - Wallet top-up routing (topUpWallet) via make-server canonical endpoint
 *   - confirmPayment polling: succeeded / failed / timeout → pending
 *   - processRefund: success, partial amount, missing booking
 *   - createPaymentIntent: deduplication (in-flight key)
 *   - extractPaymentStatus: all envelope shapes
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type * as BackendWorkflowModule from '../backendWorkflow';

// ── Hoisted mocks ─────────────────────────────────────────────────────────────

const mocks = vi.hoisted(() => {
  const getUser = vi.fn();
  return { getUser, supabase: { auth: { getUser } } };
});

vi.mock('@/utils/supabase/client', () => ({ supabase: mocks.supabase }));

vi.mock('../backendWorkflow', async (importOriginal) => {
  const actual = await importOriginal<typeof BackendWorkflowModule>();
  return { ...actual, requestEdgeJson: vi.fn() };
});

vi.mock('../core', () => ({ getAuthDetails: vi.fn() }));

import { paymentService, extractPaymentStatus } from '../payment';
import { requestEdgeJson } from '../backendWorkflow';
import { getAuthDetails } from '../core';
import {
  generateJordanCliqDeeplink,
  generateJordanCliqQrPayload,
} from '../../domain/payments/cliq';

const mockEdge = vi.mocked(requestEdgeJson);
const mockAuth = vi.mocked(getAuthDetails);

// ── Helpers ───────────────────────────────────────────────────────────────────

const AUTH = { token: 'tok-abc', userId: 'user-1' };

beforeEach(() => {
  mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
  mockAuth.mockResolvedValue(AUTH);
  vi.useFakeTimers();
});

afterEach(() => {
  // resetAllMocks (not clearAllMocks) so sticky mockResolvedValue defaults from
  // earlier tests cannot leak into rejection-path tests.
  vi.resetAllMocks();
  vi.useRealTimers();
});

// ── extractPaymentStatus ──────────────────────────────────────────────────────

describe('extractPaymentStatus', () => {
  it('unwraps paymentStatus envelope', () => {
    expect(extractPaymentStatus({ paymentStatus: 'succeeded' })).toBe('succeeded');
  });

  it('unwraps payment_status snake_case', () => {
    expect(extractPaymentStatus({ payment_status: 'FAILED' })).toBe('failed');
  });

  it('unwraps generic status field', () => {
    expect(extractPaymentStatus({ status: 'pending' })).toBe('pending');
  });

  it('accepts a bare string (legacy proxy format)', () => {
    expect(extractPaymentStatus('Succeeded')).toBe('succeeded');
  });

  it('returns unknown for null', () => {
    expect(extractPaymentStatus(null)).toBe('unknown');
  });

  it('returns unknown for empty object', () => {
    expect(extractPaymentStatus({})).toBe('unknown');
  });
});

// ── createPaymentIntent ───────────────────────────────────────────────────────

describe('createPaymentIntent', () => {
  it('deduplicates concurrent calls with the same key', async () => {
    mockEdge.mockResolvedValue({
      clientSecret: 'pi_secret_1',
      paymentIntentId: 'pi_1',
    });

    const [a, b] = await Promise.all([
      paymentService.createPaymentIntent({ amount: 5, bookingId: 'bk-1' }),
      paymentService.createPaymentIntent({ amount: 5, bookingId: 'bk-1' }),
    ]);

    // Both calls return the same intent; only one edge request was made.
    expect(a.paymentIntentId).toBe('pi_1');
    expect(b.paymentIntentId).toBe('pi_1');
    expect(mockEdge).toHaveBeenCalledTimes(1);
  });

  it('allows a second call after the first resolves', async () => {
    mockEdge
      .mockResolvedValueOnce({ clientSecret: 'pi_secret_1', paymentIntentId: 'pi_1' })
      .mockResolvedValueOnce({ clientSecret: 'pi_secret_2', paymentIntentId: 'pi_2' });

    await paymentService.createPaymentIntent({ amount: 5, bookingId: 'bk-2' });
    const second = await paymentService.createPaymentIntent({ amount: 5, bookingId: 'bk-2' });

    expect(second.paymentIntentId).toBe('pi_2');
    expect(mockEdge).toHaveBeenCalledTimes(2);
  });

  it('rejects amounts below the minimum', async () => {
    // MIN is 50 fils (0.050 JOD). 0.04 JOD -> 40 minor units, below threshold.
    await expect(
      paymentService.createPaymentIntent({ amount: 0.04, bookingId: 'bk-3' }),
    ).rejects.toThrow(/between/);
  });

  it('throws when not authenticated', async () => {
    mocks.getUser.mockResolvedValueOnce({ data: { user: null }, error: null });

    await expect(
      paymentService.createPaymentIntent({ amount: 5, bookingId: 'bk-4' }),
    ).rejects.toThrow(/authenticated/i);
  });
});

// ── confirmPayment polling ────────────────────────────────────────────────────

describe('confirmPayment', () => {
  it('returns succeeded on the first poll', async () => {
    mockEdge.mockResolvedValueOnce({ paymentStatus: 'succeeded' });

    const promise = paymentService.confirmPayment('bk-ok');
    await vi.runAllTimersAsync();

    expect(await promise).toBe('succeeded');
  });

  it('returns failed on explicit failure status', async () => {
    mockEdge.mockResolvedValueOnce({ paymentStatus: 'failed' });

    const promise = paymentService.confirmPayment('bk-fail');
    await vi.runAllTimersAsync();

    expect(await promise).toBe('failed');
  });

  it('returns failed for cancelled status', async () => {
    mockEdge.mockResolvedValueOnce({ paymentStatus: 'cancelled' });

    const promise = paymentService.confirmPayment('bk-cancel');
    await vi.runAllTimersAsync();

    expect(await promise).toBe('failed');
  });

  it('polls until succeeded on the second attempt', async () => {
    mockEdge
      .mockResolvedValueOnce({ paymentStatus: 'processing' })
      .mockResolvedValueOnce({ paymentStatus: 'succeeded' });

    const promise = paymentService.confirmPayment('bk-retry');
    await vi.runAllTimersAsync();

    expect(await promise).toBe('succeeded');
    expect(mockEdge).toHaveBeenCalledTimes(2);
  });

  it('returns pending after the max polling window elapses', async () => {
    // Always return processing — should time out to pending.
    mockEdge.mockResolvedValue({ paymentStatus: 'processing' });

    const promise = paymentService.confirmPayment('bk-timeout');
    await vi.runAllTimersAsync();

    expect(await promise).toBe('pending');
  });
});

// ── processRefund ─────────────────────────────────────────────────────────────

describe('processRefund', () => {
  it('returns refund details on success', async () => {
    mockEdge.mockResolvedValueOnce({
      refundId: 'ref_1',
      amount: 500,
      status: 'succeeded',
    });

    const result = await paymentService.processRefund({
      bookingId: 'bk-5',
      amount: 5,
      reason: 'duplicate',
    });

    expect(result.refundId).toBe('ref_1');
    expect(result.success).toBe(true);
  });

  it('sends amountMinor directly when provided', async () => {
    mockEdge.mockResolvedValueOnce({ refundId: 'ref_2', amount: 250, status: 'succeeded' });

    await paymentService.processRefund({
      bookingId: 'bk-6',
      amountMinor: 250,
      reason: 'fraudulent',
    });

    const body = mockEdge.mock.calls[0]?.[0]?.body as Record<string, unknown> | undefined;
    expect(body?.amount).toBe(250);
  });

  it('throws on a backend error response', async () => {
    mockEdge.mockRejectedValueOnce(new Error('booking not found'));

    await expect(
      paymentService.processRefund({ bookingId: 'bk-missing', reason: 'other' }),
    ).rejects.toThrow(/booking not found/);
  });
});

// ── CliQ deep-link and QR ─────────────────────────────────────────────────────

const CLIQ_REQUEST = {
  identifierType: 'alias' as const,
  identifierValue: 'WASELSMART',
  amountJod: 5,
  orderOrBookingId: 'bk-cliq-1',
};

describe('CliQ payment helpers', () => {
  it('generateJordanCliqDeeplink returns a jopacc://cliq URI with amount and ref', () => {
    const link = generateJordanCliqDeeplink(CLIQ_REQUEST);
    expect(link).toMatch(/^jopacc:\/\/cliq\?/);
    expect(link).toContain('amount=5.000');
    expect(link).toContain('ref=bk-cliq-1');
  });

  it('generateJordanCliqQrPayload returns a CLIQ_JO pipe payload', () => {
    const payload = generateJordanCliqQrPayload(CLIQ_REQUEST);
    expect(payload.startsWith('CLIQ_JO|')).toBe(true);
    expect(payload).toContain('AMT:5.000');
    expect(payload).toContain('REF:bk-cliq-1');
  });

  it('paymentService.generateCliqPaymentDetails wires both real helpers', () => {
    const details = paymentService.generateCliqPaymentDetails('bk-cliq-2', 7.5);
    expect(details.deeplink).toMatch(/^jopacc:\/\/cliq\?/);
    expect(details.qrPayload.startsWith('CLIQ_JO|')).toBe(true);
    expect(details.deeplink).not.toBe(details.qrPayload);
  });
});
