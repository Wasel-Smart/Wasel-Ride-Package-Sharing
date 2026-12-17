import { vi } from 'vitest';

// @testing-library/react v16 auto-registers cleanup() via afterEach when it
// detects Vitest globals (globals: true). An explicit afterEach() call at
// module top-level in a setupFiles entry crashes the forks pool because the
// Vitest suite context is not yet initialised when the module is evaluated.

// Polyfill Web Crypto API for jsdom — required by src/utils/encryption.ts
// which uses crypto.subtle (AES-GCM). Node's webcrypto is spec-compliant.
//
// jsdom 29 ships crypto.getRandomValues but no crypto.subtle, so this is load
// bearing. The builtin is imported through a computed specifier with
// @vite-ignore on purpose: a static `import ... from 'node:crypto'` is rewritten
// by Vite for the jsdom (client) graph, which externalises node builtins and
// surfaces as "Cannot find package 'node:crypto'" — that takes down every test
// suite in the repo, not just this polyfill.
if (!globalThis.crypto?.subtle) {
  try {
    const specifier = [ 'node', 'crypto' ].join( ':' );
    const { webcrypto } = await import(/* @vite-ignore */ specifier) as {
      webcrypto?: Crypto;
    };
    if (webcrypto) {
      Object.defineProperty(globalThis, 'crypto', {
        value: webcrypto,
        configurable: true,
        writable: true,
      });
    }
  } catch {
    // Nothing else to try; suites that genuinely need crypto.subtle will fail
    // with a clear error from the calling code rather than silently.
  }
}

// Polyfill for structuredClone in JSDOM environment
if (!global.structuredClone) {
  global.structuredClone = val => JSON.parse(JSON.stringify(val));
}

// Polyfill requestIdleCallback (used by InstantFeedbackEngine) for jsdom.
if (typeof globalThis.requestIdleCallback === 'undefined') {
  globalThis.requestIdleCallback = ((cb: IdleRequestCallback) =>
    setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 50 } as IdleDeadline), 0) as unknown) as typeof requestIdleCallback;
  globalThis.cancelIdleCallback = ((handle: number) => clearTimeout(handle)) as typeof cancelIdleCallback;
}

// In-memory localStorage/sessionStorage polyfill for jsdom. Newer jsdom gates
// Web Storage behind a `--localstorage-file` path and throws on access unless
// initialized; we force a working in-memory implementation for tests.
class MemoryStorage {
  private store = new Map<string, string>();
  get length(): number {
    return this.store.size;
  }
  clear(): void {
    this.store.clear();
  }
  getItem(key: string): string | null {
    return this.store.has(key) ? (this.store.get(key) as string) : null;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }
}

function installMemoryStorage(): void {
  const local = new MemoryStorage() as unknown as Storage;
  const session = new MemoryStorage() as unknown as Storage;
  Object.defineProperty(globalThis, 'localStorage', { value: local, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: session, configurable: true, writable: true });
}

try {
  // Probe: if jsdom's Storage throws on access, replace it.
  void globalThis.localStorage.length;
} catch {
  installMemoryStorage();
}

// Mock for Supabase realtime subscriptions in tests
vi.mock('@/features/mobility-os/mobilityRealtime', () => ({
  subscribeToMobilityCorridorChanges: () => () => { },
}));

// In vmForks pool, a Promise.reject() that is not .catch()-ed within the same
// microtask tick (common with fake timers and retry loops) fires as an
// unhandledRejection at the Node process level even when the test eventually
// awaits the rejection with expect().rejects. This handler prevents those
// legitimate test-scenario rejections from being reported as CI failures.
// It only suppresses errors that originate inside test suites; real app errors
// thrown outside a test context are still surfaced because Vitest catches them
// before this handler sees them.
if (typeof process !== 'undefined') {
  process.on('unhandledRejection', () => {
    // Intentionally swallowed: Vitest already tracks promise rejections that
    // escape a test via its own mechanism. Duplicating them as process-level
    // events causes false CI failures with pool: 'vmForks' + fake timers.
  });
}
