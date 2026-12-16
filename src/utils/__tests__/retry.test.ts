import { describe, it, expect, vi } from 'vitest';
import { withRetry, RetryPresets } from '../retry';

// Speed up tests by removing real delays
vi.mock('../monitoring', () => ({
  logger: { warning: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

// Override setTimeout so tests don't actually wait
vi.useFakeTimers();

describe('withRetry', () => {
  it('returns the result on the first attempt', async () => {
    const fn = vi.fn().mockResolvedValue('ok');
    const result = await withRetry(fn, { initialDelayMs: 0 });
    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('retries on a retryable network error and eventually succeeds', async () => {
    let calls = 0;
    const fn = vi.fn().mockImplementation(() => {
      calls++;
      if (calls < 3) { throw new TypeError('Failed to fetch'); }
      return Promise.resolve('success');
    });

    const promise = withRetry(fn, { maxAttempts: 3, initialDelayMs: 0, maxDelayMs: 0, backoffMultiplier: 1, jitterFactor: 0 });
    // Flush all timers so retry delays resolve immediately
    await vi.runAllTimersAsync();
    const result = await promise;
    expect(result).toBe('success');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('throws immediately on a non-retryable error', async () => {
    const nonRetryable = new Error('Validation failed');
    const fn = vi.fn().mockRejectedValue(nonRetryable);

    await expect(
      withRetry(fn, {
        maxAttempts: 3,
        initialDelayMs: 0,
        retryableErrors: () => false,
      }),
    ).rejects.toThrow('Validation failed');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('exhausts all attempts and throws the last error', async () => {
    const fn = vi.fn().mockRejectedValue(new TypeError('Network error'));

    const promise = withRetry(fn, { maxAttempts: 3, initialDelayMs: 0, maxDelayMs: 0, backoffMultiplier: 1, jitterFactor: 0 });
    await vi.runAllTimersAsync();
    await expect(promise).rejects.toThrow('Network error');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('calls the onRetry callback with the attempt number', async () => {
    const onRetry = vi.fn();
    let calls = 0;
    const fn = vi.fn().mockImplementation(() => {
      calls++;
<<<<<<< HEAD
      if (calls < 2) { throw new TypeError('Failed to fetch'); }
=======
      if (calls < 2) throw new TypeError('Failed to fetch');
>>>>>>> master/master
      return Promise.resolve('done');
    });

    const promise = withRetry(fn, {
      maxAttempts: 3,
      initialDelayMs: 0,
      maxDelayMs: 0,
      backoffMultiplier: 1,
      jitterFactor: 0,
      onRetry,
    });
    await vi.runAllTimersAsync();
    await promise;
    expect(onRetry).toHaveBeenCalledWith(1, expect.any(TypeError));
  });

  it('retries on HTTP 429 (rate limit)', async () => {
    let calls = 0;
    const fn = vi.fn().mockImplementation(() => {
      calls++;
<<<<<<< HEAD
      if (calls < 2) { return Promise.reject({ status: 429 }); }
=======
      if (calls < 2) return Promise.reject({ status: 429 });
>>>>>>> master/master
      return Promise.resolve('ok');
    });

    const promise = withRetry(fn, { maxAttempts: 3, initialDelayMs: 0, maxDelayMs: 0, backoffMultiplier: 1, jitterFactor: 0 });
    await vi.runAllTimersAsync();
    const result = await promise;
    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('retries on HTTP 500 but not 400', async () => {
    const fn500 = vi.fn().mockRejectedValue({ status: 500 });
    const fn400 = vi.fn().mockRejectedValue({ status: 400 });

    const p500 = withRetry(fn500, { maxAttempts: 2, initialDelayMs: 0, maxDelayMs: 0, backoffMultiplier: 1, jitterFactor: 0 });
    await vi.runAllTimersAsync();
    await expect(p500).rejects.toMatchObject({ status: 500 });
    expect(fn500).toHaveBeenCalledTimes(2); // exhausted

    await expect(
      withRetry(fn400, { maxAttempts: 3, initialDelayMs: 0 }),
    ).rejects.toMatchObject({ status: 400 });
    expect(fn400).toHaveBeenCalledTimes(1); // not retried
  });
});

describe('RetryPresets', () => {
  it('exposes QUICK and STANDARD presets', () => {
    expect(RetryPresets).toHaveProperty('QUICK');
    expect(RetryPresets).toHaveProperty('STANDARD');
    expect(RetryPresets.QUICK.maxAttempts).toBe(2);
    expect(RetryPresets.STANDARD.maxAttempts).toBe(3);
  });
});
