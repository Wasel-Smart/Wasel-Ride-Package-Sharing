import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));

vi.mock('@/utils/supabase/client', () => ({
  supabase: { rpc: mocks.rpc },
}));

import { checkDbRateLimit, RATE_LIMITS } from '@/utils/distributedRateLimit';

describe('checkDbRateLimit', () => {
  beforeEach(() => {
    mocks.rpc.mockReset();
  });

  it('calls the authoritative RPC with configured defaults', async () => {
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    const result = await checkDbRateLimit('user-1', 'otp');

    expect(mocks.rpc).toHaveBeenCalledWith('check_rate_limit', {
      p_user_id: 'user-1',
      p_operation: 'otp',
      p_max_attempts: 5,
      p_window_minutes: 15,
    });
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(4);
    expect(result.resetAt).toBeInstanceOf(Date);
  });

  it('uses caller-provided attempt and window limits', async () => {
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    const result = await checkDbRateLimit('user-2', 'payment', 2, 30);

    expect(mocks.rpc).toHaveBeenCalledWith('check_rate_limit', {
      p_user_id: 'user-2',
      p_operation: 'payment',
      p_max_attempts: 2,
      p_window_minutes: 30,
    });
    expect(result.remaining).toBe(1);
  });

  it('denies requests when the database says the limit is exhausted', async () => {
    mocks.rpc.mockResolvedValue({ data: false, error: null });
    const result = await checkDbRateLimit('user-3', 'withdrawal');

    expect(result).toMatchObject({ allowed: false, remaining: 0 });
    expect(result.resetAt).toBeInstanceOf(Date);
  });

  it('fails closed when the database RPC returns an error', async () => {
    mocks.rpc.mockResolvedValue({ data: true, error: { message: 'database unavailable' } });
    const result = await checkDbRateLimit('user-4', 'login');

    expect(result.allowed).toBe(false);
    expect(result.remaining).toBe(0);
  });

  it('fails closed when the database RPC throws', async () => {
    mocks.rpc.mockRejectedValue(new Error('network unavailable'));
    const result = await checkDbRateLimit('user-5', 'payment', 3, 10);

    expect(result.allowed).toBe(false);
    expect(result.remaining).toBe(0);
    expect(result.resetAt).toBeInstanceOf(Date);
  });
});

describe('RATE_LIMITS', () => {
  it('defines stricter OTP and withdrawal limits than general API traffic', () => {
    expect(RATE_LIMITS.otp.maxAttempts).toBeLessThan(RATE_LIMITS.apiGeneral.maxAttempts);
    expect(RATE_LIMITS.walletWithdraw.maxAttempts).toBeLessThan(RATE_LIMITS.apiGeneral.maxAttempts);
  });

  it('uses a 15-minute login window and 10-minute OTP window', () => {
    expect(RATE_LIMITS.login.windowMinutes).toBe(15);
    expect(RATE_LIMITS.otp.windowMinutes).toBe(10);
  });
});
