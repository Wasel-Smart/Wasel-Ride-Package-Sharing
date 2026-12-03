import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const dependencies = vi.hoisted(() => ({
  checkSupabaseConnection: vi.fn(),
  breakerState: 'CLOSED' as 'OPEN' | 'CLOSED',
  breakerReset: vi.fn(),
}));

vi.mock('../../src/services/core/api-resolver', () => ({
  API_URL: '',
  publicAnonKey: '',
}));

vi.mock('../../src/utils/supabase/client', () => ({
  checkSupabaseConnection: dependencies.checkSupabaseConnection,
  supabase: null,
}));

vi.mock('../../src/utils/circuitBreaker', () => ({
  CircuitState: { OPEN: 'OPEN', CLOSED: 'CLOSED' },
  circuitBreakers: {
    get: vi.fn(() => ({
      getState: () => dependencies.breakerState,
      reset: dependencies.breakerReset,
    })),
  },
}));

vi.mock('../../src/services/core/edge-headers', () => ({
  createEdgeHeaders: vi.fn(() => ({})),
}));

import {
  getAvailabilitySnapshot,
  getNetworkOnline,
  isEdgeFunctionAvailable,
  markEdgeFunctionUnavailable,
  probeBackendHealth,
  setBackendStatus,
  setEdgeFunctionAvailability,
  startAvailabilityPolling,
  stopAvailabilityPolling,
  subscribeAvailability,
  warmUpServer,
} from '../../src/services/core/availability';

function setOnline(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    value: online,
  });
}

beforeEach(() => {
  vi.useRealTimers();
  setOnline(true);
  setEdgeFunctionAvailability(false);
  setBackendStatus('degraded');
  dependencies.checkSupabaseConnection.mockReset();
  dependencies.checkSupabaseConnection.mockResolvedValue(true);
  dependencies.breakerState = 'CLOSED';
  dependencies.breakerReset.mockReset();
});

afterEach(() => {
  stopAvailabilityPolling();
  vi.useRealTimers();
});

describe('availability state', () => {
  it('reports the browser network state', () => {
    expect(getNetworkOnline()).toBe(true);
    setOnline(false);
    expect(getNetworkOnline()).toBe(false);
  });

  it('notifies listeners only when edge availability changes', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeAvailability(listener);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]![0]).toMatchObject({
      networkOnline: true,
      edgeFunctionAvailable: false,
      backendStatus: 'degraded',
      usingFallbackMode: true,
    });

    setEdgeFunctionAvailability(false);
    expect(listener).toHaveBeenCalledTimes(1);

    setEdgeFunctionAvailability(true);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(isEdgeFunctionAvailable()).toBe(true);

    unsubscribe();
    setEdgeFunctionAvailability(false);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('returns offline snapshots even if the last edge check was healthy', () => {
    setEdgeFunctionAvailability(true);
    setBackendStatus('healthy');
    setOnline(false);

    expect(getAvailabilitySnapshot()).toMatchObject({
      networkOnline: false,
      edgeFunctionAvailable: true,
      backendStatus: 'offline',
      usingFallbackMode: false,
    });
  });

  it('marks the edge unavailable and selects degraded or offline status', () => {
    setEdgeFunctionAvailability(true);
    markEdgeFunctionUnavailable();
    expect(isEdgeFunctionAvailable()).toBe(false);
    expect(getAvailabilitySnapshot().backendStatus).toBe('degraded');

    setOnline(false);
    markEdgeFunctionUnavailable();
    expect(getAvailabilitySnapshot().backendStatus).toBe('offline');
  });

  it('notifies subscribers when the browser returns online and resets an open breaker', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeAvailability(listener);
    dependencies.breakerState = 'OPEN';

    window.dispatchEvent(new Event('online'));

    expect(listener).toHaveBeenCalledTimes(2);
    expect(dependencies.breakerReset).toHaveBeenCalledOnce();
    unsubscribe();
  });

  it('notifies subscribers when the browser goes offline', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeAvailability(listener);

    window.dispatchEvent(new Event('offline'));

    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });
});

describe('backend health probes and warm-up', () => {
  it('marks the backend offline without probing Supabase when the network is down', async () => {
    setOnline(false);

    const snapshot = await probeBackendHealth();

    expect(snapshot.backendStatus).toBe('offline');
    expect(dependencies.checkSupabaseConnection).not.toHaveBeenCalled();
  });

  it('uses the Supabase health check when the Edge URL or public key is absent', async () => {
    dependencies.checkSupabaseConnection.mockResolvedValue(true);

    const snapshot = await probeBackendHealth();

    expect(dependencies.checkSupabaseConnection).toHaveBeenCalledWith(true);
    expect(snapshot).toMatchObject({
      edgeFunctionAvailable: true,
      backendStatus: 'healthy',
      usingFallbackMode: false,
    });
  });

  it('marks the backend degraded when the Supabase health check fails', async () => {
    dependencies.checkSupabaseConnection.mockResolvedValue(false);

    const snapshot = await probeBackendHealth();

    expect(snapshot).toMatchObject({
      edgeFunctionAvailable: false,
      backendStatus: 'degraded',
      usingFallbackMode: true,
    });
  });

  it('warms the server through Supabase when Edge transport is not configured', async () => {
    dependencies.checkSupabaseConnection.mockResolvedValue(true);

    await expect(warmUpServer()).resolves.toBeUndefined();
    expect(dependencies.checkSupabaseConnection).toHaveBeenCalledWith(true);
    expect(isEdgeFunctionAvailable()).toBe(true);
  });

  it('does not repeat a successful warm-up', async () => {
    dependencies.checkSupabaseConnection.mockResolvedValue(true);

    await warmUpServer();
    dependencies.checkSupabaseConnection.mockClear();
    await warmUpServer();

    expect(dependencies.checkSupabaseConnection).not.toHaveBeenCalled();
  });
});

describe('availability polling lifecycle', () => {
  it('starts one polling timer and stops it through the returned cleanup function', async () => {
    vi.useFakeTimers();
    dependencies.checkSupabaseConnection.mockResolvedValue(true);

    const cleanup = startAvailabilityPolling(100);
    const secondCleanup = startAvailabilityPolling(100);

    expect(typeof cleanup).toBe('function');
    expect(typeof secondCleanup).toBe('function');

    await vi.advanceTimersByTimeAsync(100);
    expect(dependencies.checkSupabaseConnection).toHaveBeenCalledTimes(1);

    cleanup();
    await vi.advanceTimersByTimeAsync(500);
    expect(dependencies.checkSupabaseConnection).toHaveBeenCalledTimes(1);
  });

  it('allows polling to be stopped directly and restarted', async () => {
    vi.useFakeTimers();
    dependencies.checkSupabaseConnection.mockResolvedValue(true);

    startAvailabilityPolling(100);
    stopAvailabilityPolling();
    startAvailabilityPolling(100);

    await vi.advanceTimersByTimeAsync(100);

    expect(dependencies.checkSupabaseConnection).toHaveBeenCalledTimes(1);
  });
});
