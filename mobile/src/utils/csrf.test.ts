import { CSRF_HEADER, getCsrfToken, resetCsrfTokenForTests } from './csrf';

describe('mobile csrf header helper', () => {
  beforeEach(() => resetCsrfTokenForTests());

  it('uses the header name the edge function requires', () => {
    expect(CSRF_HEADER).toBe('x-csrf-token');
  });

  it('returns a non-empty token that is stable within a session', () => {
    const first = getCsrfToken();
    expect(first.length).toBeGreaterThan(8);
    expect(getCsrfToken()).toBe(first);
  });

  it('issues a fresh token after a reset', () => {
    const first = getCsrfToken();
    resetCsrfTokenForTests();
    expect(getCsrfToken()).not.toBe(first);
  });
  it('uses the documented fallback when Web Crypto is unavailable', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    try {
      Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined });
      const token = getCsrfToken();
      expect(token).toMatch(/^m_fb_/);
    } finally {
      if (original) Object.defineProperty(globalThis, 'crypto', original);
      else Reflect.deleteProperty(globalThis, 'crypto');
    }
  });

  it('uses the fallback when the secure random source throws', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    try {
      Object.defineProperty(globalThis, 'crypto', {
        configurable: true,
        value: { getRandomValues: () => { throw new Error('entropy unavailable'); } },
      });
      expect(getCsrfToken()).toMatch(/^m_fb_/);
    } finally {
      if (original) Object.defineProperty(globalThis, 'crypto', original);
      else Reflect.deleteProperty(globalThis, 'crypto');
    }
  });

});
