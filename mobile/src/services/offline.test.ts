const mockMmkvStore = new Map<string, string>();

jest.mock('react-native-mmkv', () => ({
  MMKV: jest.fn().mockImplementation(() => ({
    getString: (key: string) => mockMmkvStore.get(key),
    set: (key: string, value: string) => {
      mockMmkvStore.set(key, value);
    },
    delete: (key: string) => {
      mockMmkvStore.delete(key);
    },
    getAllKeys: () => Array.from(mockMmkvStore.keys()),
  })),
}));

let mockNetInfoListener:
  | ((state: { isConnected: boolean | null; isInternetReachable?: boolean | null }) => void)
  | undefined;

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: {
    fetch: jest.fn().mockResolvedValue({ isConnected: true, isInternetReachable: true }),
    addEventListener: jest.fn((cb: (state: any) => void) => {
      mockNetInfoListener = cb;
      return () => {
        mockNetInfoListener = undefined;
      };
    }),
  },
}));

jest.mock('../services/auth', () => ({
  mobileAuth: {
    getAccessToken: jest.fn(),
    getUser: jest.fn(),
  },
}));

import { mobileAuth } from '../services/auth';
import { offlineService } from '../services/offline';

const QUEUE_KEY = '@wasel:offline_queue';
let actionId = 0;

function seedQueuedAction(type: string, payload: Record<string, unknown>, retries = 0) {
  const action = {
    id: `offline-test-${++actionId}`,
    type,
    payload,
    timestamp: Date.now(),
    retries,
  };
  mockMmkvStore.set(QUEUE_KEY, JSON.stringify([action]));
  return action;
}

function goOnline() {
  mockNetInfoListener?.({ isConnected: true, isInternetReachable: true });
}
function goOffline() {
  mockNetInfoListener?.({ isConnected: false, isInternetReachable: false });
}

async function flushMicrotasks() {
  await new Promise(resolve => setTimeout(resolve, 0));
}

describe('OfflineService', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockMmkvStore.clear();
    actionId = 0;
    process.env.EXPO_PUBLIC_API_URL = 'https://api.wasel14.online';
    (mobileAuth.getAccessToken as jest.Mock).mockReturnValue('token-123');
    (mobileAuth.getUser as jest.Mock).mockReturnValue({ id: 'user-1' });
    await flushMicrotasks();
    goOnline();
  });

  describe('queueOfflineAction', () => {
    it('skips a duplicate action already in the persisted dedup cache', async () => {
      goOffline();
      await offlineService.queueOfflineAction({ type: 'ISSUE_REPORT', payload: { note: 'pothole' } });
      await offlineService.queueOfflineAction({ type: 'ISSUE_REPORT', payload: { note: 'pothole' } });

      expect((await offlineService.getStats()).queueSize).toBe(1);
    });

    it('drops the oldest queued action once the queue is full', async () => {
      goOffline();
      const seeded = Array.from({ length: 100 }, (_, i) => ({
        id: `seed-${i}`,
        type: 'ISSUE_REPORT',
        payload: { n: i },
        timestamp: i,
        retries: 0,
      }));
      mockMmkvStore.set(QUEUE_KEY, JSON.stringify(seeded));

      await offlineService.queueOfflineAction({ type: 'RIDE_REQUEST', payload: { from: 'A', to: 'B' } });

      expect((await offlineService.getStats()).queueSize).toBe(100);
    });
  });

  describe('syncOfflineQueue', () => {
    it('does not attempt to sync while offline', async () => {
      goOffline();
      await offlineService.queueOfflineAction({ type: 'ISSUE_REPORT', payload: { note: 'x' } });
      global.fetch = jest.fn();

      await offlineService.syncOfflineQueue();

      expect(global.fetch).not.toHaveBeenCalled();
      expect((await offlineService.getStats()).queueSize).toBe(1);
    });

    it('does nothing when the queue is empty', async () => {
      global.fetch = jest.fn();

      await offlineService.syncOfflineQueue();

      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('removes an action from the queue once it syncs successfully', async () => {
      seedQueuedAction('ISSUE_REPORT', { note: 'broken light' });
      global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200 });

      await offlineService.syncOfflineQueue();

      expect(global.fetch).toHaveBeenCalledWith(
        'https://api.wasel14.online/reports',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'X-Idempotency-Key': expect.any(String),
            Authorization: 'Bearer token-123',
          }),
        }),
      );
      expect((await offlineService.getStats()).queueSize).toBe(0);
    });

    it('treats a 409 idempotent replay as success', async () => {
      seedQueuedAction('ISSUE_REPORT', { note: 'dup' });
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 409 });

      await offlineService.syncOfflineQueue();

      expect((await offlineService.getStats()).queueSize).toBe(0);
    });

    it('keeps a failed action in the queue with an incremented retry count', async () => {
      seedQueuedAction('ISSUE_REPORT', { note: 'server down' });
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500, statusText: 'Server Error' });

      await offlineService.syncOfflineQueue();

      expect((await offlineService.getStats()).queueSize).toBe(1);
    });

    it('discards an action once it exceeds the max retry count', async () => {
      seedQueuedAction('ISSUE_REPORT', { note: 'x' }, 5);
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500, statusText: 'Server Error' });

      await offlineService.syncOfflineQueue();

      expect((await offlineService.getStats()).queueSize).toBe(0);
    });

    it('builds a normalized trip payload for a queued ride request lacking from/to', async () => {
      seedQueuedAction('RIDE_REQUEST', {
        origin_address: 'Amman',
        dest_address: 'Zarqa',
        origin_lat: 31.9,
        origin_lng: 35.9,
        dest_lat: 32.0,
        dest_lng: 36.0,
        seats: 2,
        notes: 'n',
      });

      const tripsResponse = {
        ok: true,
        status: 200,
        json: async () => [{ id: 'trip-abc' }],
      };
      const bookingsResponse = {
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
        statusText: 'OK',
      };
      let callCount = 0;
      global.fetch = jest.fn().mockImplementation(() => {
        callCount++;
        return Promise.resolve(callCount === 1 ? tripsResponse : bookingsResponse);
      });

      await offlineService.syncOfflineQueue();

      const calls = (global.fetch as jest.Mock).mock.calls;
      expect(calls[0][0]).toMatch(/trips\/search/);

      const [, bookingOptions] = calls[1];
      const body = JSON.parse(bookingOptions.body);
      expect(body.trip_id).toBe('trip-abc');
      expect(body.seats_requested).toBe(2);
      expect(body.pickup_stop).toBe('Amman');
      expect(body.dropoff_stop).toBe('Zarqa');
      expect((await offlineService.getStats()).queueSize).toBe(0);
    });

    it('fails and retries a RIDE_CANCEL queued without a bookingId or rideId', async () => {
      seedQueuedAction('RIDE_CANCEL', { reason: 'changed my mind' });
      global.fetch = jest.fn();

      await offlineService.syncOfflineQueue();

      expect(global.fetch).not.toHaveBeenCalled();
      expect((await offlineService.getStats()).queueSize).toBe(1);
    });

    it('fails a queued PROFILE_UPDATE when there is no authenticated user', async () => {
      (mobileAuth.getUser as jest.Mock).mockReturnValue(null);
      seedQueuedAction('PROFILE_UPDATE', { name: 'New Name' });
      global.fetch = jest.fn();

      await offlineService.syncOfflineQueue();

      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('fails every queued action when there is no access token', async () => {
      (mobileAuth.getAccessToken as jest.Mock).mockReturnValue(null);
      seedQueuedAction('ISSUE_REPORT', { note: 'x' });
      global.fetch = jest.fn();

      await offlineService.syncOfflineQueue();

      expect(global.fetch).not.toHaveBeenCalled();
      expect((await offlineService.getStats()).queueSize).toBe(1);
    });

    it('refuses to sync against a disallowed API host', async () => {
      process.env.EXPO_PUBLIC_API_URL = 'http://169.254.169.254';
      seedQueuedAction('ISSUE_REPORT', { note: 'x' });
      global.fetch = jest.fn();

      await offlineService.syncOfflineQueue();

      expect(global.fetch).not.toHaveBeenCalled();
      expect((await offlineService.getStats()).queueSize).toBe(1);
    });

    it('refuses cleartext API URLs outside localhost', async () => {
      process.env.EXPO_PUBLIC_API_URL = 'http://api.wasel14.online';
      seedQueuedAction('ISSUE_REPORT', { note: 'x' });
      global.fetch = jest.fn();

      await offlineService.syncOfflineQueue();

      expect(global.fetch).not.toHaveBeenCalled();
      expect((await offlineService.getStats()).queueSize).toBe(1);
    });

    it('automatically syncs the queue when connectivity is restored', async () => {
      goOffline();
      await offlineService.queueOfflineAction({ type: 'ISSUE_REPORT', payload: { note: 'auto sync me' } });
      global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200 });

      goOnline();
      await flushMicrotasks();

      expect(global.fetch).toHaveBeenCalled();
    });
  });

  describe('cacheData / getCachedData', () => {
    it('returns cached data before it expires', async () => {
      await offlineService.cacheData('foo', { a: 1 }, 1000);
      const result = await offlineService.getCachedData<{ a: number }>('foo');
      expect(result).toEqual({ a: 1 });
    });

    it('returns null and evicts the entry once it has expired', async () => {
      const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
      await offlineService.cacheData('bar', { b: 2 }, 500);
      nowSpy.mockReturnValue(1_000_000 + 600);

      const result = await offlineService.getCachedData('bar');

      expect(result).toBeNull();
      nowSpy.mockRestore();
    });

    it('returns null for a key that was never cached', async () => {
      const result = await offlineService.getCachedData('nope');
      expect(result).toBeNull();
    });
  });

  describe('clearCache / clearOfflineQueue', () => {
    it('removes only cache entries, not the offline queue, on clearCache', async () => {
      goOffline();
      await offlineService.queueOfflineAction({ type: 'ISSUE_REPORT', payload: { note: 'x' } });
      await offlineService.cacheData('foo', { a: 1 });

      await offlineService.clearCache();

      const stats = await offlineService.getStats();
      expect(stats.cacheSize).toBe(0);
      expect(stats.queueSize).toBe(1);
    });

    it('empties the offline queue on clearOfflineQueue', async () => {
      goOffline();
      await offlineService.queueOfflineAction({ type: 'ISSUE_REPORT', payload: { note: 'x' } });

      await offlineService.clearOfflineQueue();

      expect((await offlineService.getStats()).queueSize).toBe(0);
    });
  });

  describe('network state', () => {
    it('reports the current online state to a new subscriber immediately', () => {
      goOnline();
      const cb = jest.fn();
      const unsubscribe = offlineService.subscribeToNetworkState(cb);

      expect(cb).toHaveBeenCalledWith(true);
      unsubscribe();
    });

    it('stops notifying a subscriber after it unsubscribes', () => {
      const cb = jest.fn();
      const unsubscribe = offlineService.subscribeToNetworkState(cb);
      cb.mockClear();
      unsubscribe();

      goOffline();

      expect(cb).not.toHaveBeenCalled();
      goOnline();
    });
  });
  describe('cache convenience methods and statistics', () => {
    it('round-trips ride history, active ride, and driver information', async () => {
      const history = [{ id: 'trip-1' }, { id: 'trip-2' }];
      const activeRide = { id: 'trip-active' };
      const driver = { id: 'driver-1', status: 'verified' };

      await offlineService.cacheRideHistory(history);
      await offlineService.cacheActiveRide(activeRide);
      await offlineService.cacheDriverInfo('driver-1', driver);

      await expect(offlineService.getCachedRideHistory()).resolves.toEqual(history);
      await expect(offlineService.getCachedActiveRide()).resolves.toEqual(activeRide);
      await expect(offlineService.getCachedDriverInfo('driver-1')).resolves.toEqual(driver);
    });

    it('notifies stats subscribers with current counts and stops after unsubscribe', async () => {
      const callback = jest.fn();
      const unsubscribe = offlineService.subscribeToStats(callback);

      await flushMicrotasks();
      expect(callback).toHaveBeenCalledWith(expect.objectContaining({
        queueSize: 0,
        cacheSize: 0,
        isOnline: true,
      }));

      callback.mockClear();
      await offlineService.cacheData('stats-item', { ok: true });
      await flushMicrotasks();
      expect(callback).toHaveBeenCalledWith(expect.objectContaining({ cacheSize: 1 }));

      callback.mockClear();
      unsubscribe();
      await offlineService.cacheData('after-unsubscribe', { ok: true });
      await flushMicrotasks();
      expect(callback).not.toHaveBeenCalled();
    });

    it('reports the device connectivity state', () => {
      goOffline();
      expect(offlineService.isDeviceOnline()).toBe(false);
      goOnline();
      expect(offlineService.isDeviceOnline()).toBe(true);
    });
  });

  describe('additional queued action contracts', () => {
    it('dispatches rating, package, bus, and scheduled ride actions with idempotency', async () => {
      const actions = [
        { id: 'rating-1', type: 'RIDE_RATING', payload: { bookingId: 'booking-1', rating: 5 }, timestamp: Date.now(), retries: 0 },
        { id: 'package-1', type: 'PACKAGE_REQUEST', payload: { weightKg: 2 }, timestamp: Date.now(), retries: 0 },
        { id: 'bus-1', type: 'BUS_BOOKING', payload: { routeId: 'route-1' }, timestamp: Date.now(), retries: 0 },
        { id: 'scheduled-1', type: 'SCHEDULED_RIDE_CREATE', payload: { pickup: 'Amman' }, timestamp: Date.now(), retries: 0 },
      ];
      mockMmkvStore.set(QUEUE_KEY, JSON.stringify(actions));
      global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200 });

      await offlineService.syncOfflineQueue();

      expect(global.fetch).toHaveBeenCalledTimes(4);
      const urls = (global.fetch as jest.Mock).mock.calls.map(call => call[0]);
      expect(urls).toEqual(expect.arrayContaining([
        'https://api.wasel14.online/ratings',
        'https://api.wasel14.online/v1/packages',
        'https://api.wasel14.online/bus/bookings',
        'https://api.wasel14.online/scheduled-pickups',
      ]));
      expect((await offlineService.getStats()).queueSize).toBe(0);
    });

    it('discards expired queued actions without making network requests', async () => {
      mockMmkvStore.set(QUEUE_KEY, JSON.stringify([{
        id: 'expired-1', type: 'ISSUE_REPORT', payload: { note: 'old' },
        timestamp: 1, expiresAt: Date.now() - 1000, retries: 0,
      }]));
      global.fetch = jest.fn();

      await offlineService.syncOfflineQueue();

      expect(global.fetch).not.toHaveBeenCalled();
      expect((await offlineService.getStats()).queueSize).toBe(0);
    });

    it('keeps unknown action types queued for safe manual recovery', async () => {
      mockMmkvStore.set(QUEUE_KEY, JSON.stringify([{
        id: 'unknown-1', type: 'UNKNOWN_ACTION', payload: {}, timestamp: Date.now(), retries: 0,
      }]));
      global.fetch = jest.fn();

      await offlineService.syncOfflineQueue();

      expect(global.fetch).not.toHaveBeenCalled();
      expect((await offlineService.getStats()).queueSize).toBe(1);
    });
  });

});
