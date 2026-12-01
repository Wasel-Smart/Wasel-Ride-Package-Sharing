import { describe, expect, it } from 'vitest';
import { createIdempotencyKey } from '@/utils/requestCorrelation';

const BACKEND_KEY = /^[A-Za-z0-9_-]{16,128}$/;

describe('createIdempotencyKey', () => {
  it('produces keys accepted by the backend idempotency pattern', () => {
    expect(createIdempotencyKey('user-123', 'wallet_send')).toMatch(BACKEND_KEY);
  });

  it('sanitises characters the backend would reject', () => {
    const key = createIdempotencyKey('user:1/@x.com', 'top up: card');
    expect(key).toMatch(BACKEND_KEY);
    expect(key).not.toMatch(/[:/@. ]/);
  });

  it('never exceeds 128 characters and keeps the random suffix intact', () => {
    const a = createIdempotencyKey('u'.repeat(500), 'o'.repeat(500));
    const b = createIdempotencyKey('u'.repeat(500), 'o'.repeat(500));
    expect(a.length).toBeLessThanOrEqual(128);
    expect(a).toMatch(BACKEND_KEY);
    expect(a).not.toBe(b);
  });

  it('is unique across calls for the same scope', () => {
    const keys = new Set(Array.from({ length: 200 }, () => createIdempotencyKey('u', 'op')));
    expect(keys.size).toBe(200);
  });

  it('is valid even for empty inputs', () => {
    expect(createIdempotencyKey('', '')).toMatch(BACKEND_KEY);
  });
});
