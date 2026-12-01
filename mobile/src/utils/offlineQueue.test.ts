import { OFFLINE_ACTION_MAX_AGE_MS, createOfflineAction, incrementOfflineRetry, resolveOfflineQueueResult } from './offlineQueue';

const mk = (id: string, retries = 0) => ({ id, type: 'RIDE_REQUEST' as const, payload: {}, timestamp: 1, expiresAt: 2, retries });

describe('offlineQueue', () => {
  it('creates a deterministic action with expiry', () => {
    const a = createOfflineAction({ type: 'RIDE_REQUEST', payload: { x: 1 } }, { now: 1000, random: () => 'abc' });
    expect(a).toMatchObject({ id: 'action_1000_abc', timestamp: 1000, expiresAt: 1000 + OFFLINE_ACTION_MAX_AGE_MS, retries: 0 });
  });
  it('works without a crypto global (Hermes)', () => {
    const original = globalThis.crypto;
    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
    try {
      expect(createOfflineAction({ type: 'RIDE_CANCEL', payload: null }).id).toMatch(/^action_\d+_[a-z0-9]+$/);
    } finally {
      Object.defineProperty(globalThis, 'crypto', { value: original, configurable: true });
    }
  });
  it('removes successes and swaps in failed updates', () => {
    const out = resolveOfflineQueueResult([mk('a'), mk('b'), mk('c')], ['a'], [mk('b', 2)]);
    expect(out.map(x => x.id)).toEqual(['b', 'c']);
    expect(out[0]?.retries).toBe(2);
  });
  it('increments retries until the cap then drops', () => {
    expect(incrementOfflineRetry(mk('a', 0))?.retries).toBe(1);
    expect(incrementOfflineRetry(mk('a', 3))).toBeNull();
    expect(incrementOfflineRetry(mk('a', 1), 1)).toBeNull();
  });
});
