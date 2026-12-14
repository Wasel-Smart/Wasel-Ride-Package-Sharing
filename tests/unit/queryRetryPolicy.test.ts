import { describe, expect, it } from 'vitest';
import { getHttpStatus, isRetryableStatus, shouldRetryQuery } from '@/utils/performance/retryPolicy';

describe('getHttpStatus', () => {
  it('reads status from the common error shapes', () => {
    expect(getHttpStatus({ status: 404 })).toBe(404);
    expect(getHttpStatus({ statusCode: 503 })).toBe(503);
    expect(getHttpStatus({ response: { status: 401 } })).toBe(401);
  });
  it('ignores values that are not HTTP statuses', () => {
    expect(getHttpStatus(new Error('boom'))).toBeUndefined();
    expect(getHttpStatus({ status: 'bad' })).toBeUndefined();
    expect(getHttpStatus({ status: 0 })).toBeUndefined();
    expect(getHttpStatus(null)).toBeUndefined();
    expect(getHttpStatus('x')).toBeUndefined();
  });
});

describe('isRetryableStatus', () => {
  it('does not retry client errors, except timeout and rate limit', () => {
    for (const s of [400, 401, 403, 404, 409, 422]) { expect(isRetryableStatus(s)).toBe(false); }
    expect(isRetryableStatus(408)).toBe(true);
    expect(isRetryableStatus(429)).toBe(true);
  });
  it('retries server errors and unknown failures', () => {
    for (const s of [500, 502, 503, 504, undefined]) { expect(isRetryableStatus(s)).toBe(true); }
  });
});

describe('shouldRetryQuery', () => {
  it('caps the number of retries', () => {
    const err = new Error('Failed to fetch');
    expect(shouldRetryQuery(0, err)).toBe(true);
    expect(shouldRetryQuery(1, err)).toBe(true);
    expect(shouldRetryQuery(2, err)).toBe(false);
    expect(shouldRetryQuery(0, err, 0)).toBe(false);
  });
  it('fails fast on a 401 or 404', () => {
    expect(shouldRetryQuery(0, { status: 401 })).toBe(false);
    expect(shouldRetryQuery(0, { status: 404 })).toBe(false);
    expect(shouldRetryQuery(0, { status: 503 })).toBe(true);
  });
});
