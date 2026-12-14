jest.mock('../lib/config', () => ({
  waselMobileConfig: {
    hasSupabase: true,
    apiUrl: 'https://wasel14.online',
    authRedirectUrl: 'wasel://auth/callback',
  },
  supabase: {
    auth: {
      getUser: jest.fn(),
    },
    from: jest.fn(),
  },
}));

jest.mock('../services/offline', () => ({
  offlineService: {
    isDeviceOnline: jest.fn().mockReturnValue(true),
    queueOfflineAction: jest.fn(),
    cacheActiveRide: jest.fn(),
    getCachedActiveRide: jest.fn().mockResolvedValue(null),
    cacheRideHistory: jest.fn(),
    getCachedRideHistory: jest.fn().mockResolvedValue(null),
    cacheDriverInfo: jest.fn(),
    getCachedDriverInfo: jest.fn().mockResolvedValue(null),
  },
}));

jest.mock('../lib/api', () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
    request: jest.fn(),
  },
}));

jest.mock('../services/auth', () => ({
  mobileAuth: {
    getUser: jest.fn().mockReturnValue({ id: 'user-1' }),
    getAccessToken: jest.fn().mockReturnValue('test-token'),
  },
}));

import { RideLifecycleService, type Ride, type RideRequest } from '../services/ride';

beforeAll(() => {
  process.env.EXPO_PUBLIC_API_URL = 'https://api.test.wasel';
});

afterAll(() => {
  delete process.env.EXPO_PUBLIC_API_URL;
});

describe('RideLifecycleService', () => {
  let service: RideLifecycleService;

  const validRequest: RideRequest = {
    origin: { latitude: 31.95, longitude: 35.91, address: 'Amman' },
    destination: { latitude: 31.96, longitude: 35.88, address: 'Aqaba' },
    seats: 2,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    const { apiClient } = require('../lib/api');
    apiClient.get.mockReset();
    apiClient.post.mockReset().mockResolvedValue({ data: {}, error: null, status: 200 });
    service = new RideLifecycleService();
  });

  describe('requestRide', () => {
    const availableTrip = {
      id: 'trip-1',
      from: 'Amman',
      to: 'Aqaba',
      date: '2026-01-01',
      time: '08:00',
      seats: 3,
      price: 8,
      driver: { id: 'driver-1', name: 'Driver', rating: 5, verified: true },
    };

    it('returns error when user is not authenticated', async () => {
      const { mobileAuth } = require('../services/auth');
      mobileAuth.getUser.mockReturnValueOnce(null);

      const result = await service.requestRide(validRequest);
      expect(result.error).toEqual(new Error('User not authenticated'));
    });

    it('queues action when offline', async () => {
      const { offlineService } = require('../services/offline');
      offlineService.isDeviceOnline.mockReturnValueOnce(false);

      const result = await service.requestRide(validRequest);
      expect(result.error).toBeDefined();
      expect(offlineService.queueOfflineAction).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'RIDE_REQUEST' }),
      );
    });

    it('books the first available trip and returns the ride on success', async () => {
      const ride: Ride = {
        id: 'booking-1',
        riderId: 'user-1',
        origin: validRequest.origin,
        destination: validRequest.destination,
        status: 'requested',
        requestedAt: '2026-01-01T08:00:00.000Z',
      };
      const searchTrips = jest.spyOn(service, 'searchTrips').mockResolvedValue([availableTrip]);
      const bookTrip = jest.spyOn(service, 'bookTrip').mockResolvedValue({ ride });

      const result = await service.requestRide(validRequest);
      expect(result.ride).toBeDefined();
      expect(result.ride?.id).toBe('booking-1');
      expect(searchTrips).toHaveBeenCalledWith('Amman', 'Aqaba', 2, expect.any(String));
      expect(bookTrip).toHaveBeenCalledWith(availableTrip, 2, 'Amman', 'Aqaba');
    });

    it('returns the booking error when booking fails', async () => {
      const bookingError = new Error('Server error');
      jest.spyOn(service, 'searchTrips').mockResolvedValue([availableTrip]);
      jest.spyOn(service, 'bookTrip').mockResolvedValue({ error: bookingError });

      const result = await service.requestRide(validRequest);
      expect(result.error).toEqual(bookingError);
    });
  });

  describe('cancelRide', () => {
    it('queues action when offline', async () => {
      const { offlineService } = require('../services/offline');
      offlineService.isDeviceOnline.mockReturnValueOnce(false);

      const result = await service.cancelRide('ride-1', 'Changed my mind');
      expect(result).toEqual({});
      expect(offlineService.queueOfflineAction).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'RIDE_CANCEL', payload: { rideId: 'ride-1', reason: 'Changed my mind' } }),
      );
    });

    it('sends cancel request to API on success', async () => {
      const { apiClient } = require('../lib/api');
      (apiClient.post as jest.Mock).mockResolvedValue({ data: {}, error: null, status: 200 });

      const result = await service.cancelRide('ride-1');
      expect(result).toEqual({});
      expect(apiClient.post).toHaveBeenCalledWith(
        expect.stringContaining('/cancellations/bookings'),
        expect.objectContaining({ bookingId: 'ride-1', reason: 'Cancelled from mobile' }),
      );
    });
  });

  describe('rateRide', () => {
    it('queues action when offline', async () => {
      const { offlineService } = require('../services/offline');
      offlineService.isDeviceOnline.mockReturnValueOnce(false);

      const result = await service.rateRide('ride-1', 5, 'Great ride');
      expect(result).toEqual({});
      expect(offlineService.queueOfflineAction).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'RIDE_RATING' }),
      );
    });

    it('sends rating to API on success', async () => {
      const { apiClient } = require('../lib/api');
      apiClient.post.mockResolvedValueOnce({ data: { ok: true }, error: null, status: 200 });

      const result = await service.rateRide('ride-1', 5, 'Great ride');
      expect(result.error).toBeUndefined();
    });
  });

  describe('getActiveRide', () => {
    it('returns cached ride when offline', async () => {
      const { offlineService } = require('../services/offline');
      offlineService.isDeviceOnline.mockReturnValueOnce(false);
      const cachedRide = { id: 'ride-1', status: 'requested' };
      offlineService.getCachedActiveRide.mockResolvedValueOnce(cachedRide);

      const ride = await service.getActiveRide();
      expect(ride).toEqual(cachedRide);
    });

    it('returns null when no active ride online', async () => {
      const { apiClient } = require('../lib/api');
      apiClient.get.mockResolvedValueOnce({
        data: { ride: null },
        error: null,
        status: 200,
      });

      const ride = await service.getActiveRide();
      expect(ride).toBeNull();
    });
  });

  describe('getRideHistory', () => {
    it('returns cached history when offline', async () => {
      const { offlineService } = require('../services/offline');
      offlineService.isDeviceOnline.mockReturnValueOnce(false);
      offlineService.getCachedRideHistory.mockResolvedValueOnce([{ id: 'ride-1' }]);

      const rides = await service.getRideHistory();
      expect(rides).toHaveLength(1);
    });

    it('returns rides from API on success', async () => {
      const { apiClient } = require('../lib/api');
      apiClient.get.mockResolvedValueOnce({
        data: [{ id: 'ride-1', status: 'completed', pickup_stop: 'Amman', dropoff_stop: 'Aqaba', created_at: '2026-01-01' }],
        error: null,
        status: 200,
      });

      const rides = await service.getRideHistory();
      expect(rides).toHaveLength(1);
      expect(rides[0].id).toBe('ride-1');
    });

    it('returns bookings from API wrapped in { bookings } envelope', async () => {
      const { apiClient } = require('../lib/api');
      apiClient.get.mockResolvedValueOnce({
        data: { bookings: [{ id: 'ride-2', status: 'completed', pickup_stop: 'City A', dropoff_stop: 'City B', created_at: '2026-02-01' }] },
        error: null,
        status: 200,
      });

      const rides = await service.getRideHistory();
      expect(rides).toHaveLength(1);
      expect(rides[0].id).toBe('ride-2');
    });
  });

  describe('canRateRide', () => {
    it('returns the server eligibility result', async () => {
      const { apiClient } = require('../lib/api');
      apiClient.get.mockResolvedValueOnce({ data: { canRate: true }, error: null, status: 200 });

      await expect(service.canRateRide('booking / 1')).resolves.toBe(true);
      expect(apiClient.get).toHaveBeenCalledWith('/ratings/bookings/booking%20%2F%201/eligibility');
    });

    it('fails closed when the eligibility request is rejected', async () => {
      const { apiClient } = require('../lib/api');
      apiClient.get.mockRejectedValueOnce(new Error('Network unavailable'));

      await expect(service.canRateRide('booking-1')).resolves.toBe(false);
    });

    it('does not request eligibility for an empty booking id', async () => {
      const { apiClient } = require('../lib/api');

      await expect(service.canRateRide('')).resolves.toBe(false);
      expect(apiClient.get).not.toHaveBeenCalled();
    });
  });

  describe('subscribe', () => {
    it('notifies listeners with current state', () => {
      const listener = jest.fn();
      const unsubscribe = service.subscribe(listener);
      expect(listener).toHaveBeenCalledWith(null);
      unsubscribe();
    });

    it('unsubscribes properly', () => {
      const listener = jest.fn();
      const unsubscribe = service.subscribe(listener);
      unsubscribe();
      expect(listener).toHaveBeenCalledTimes(1);
    });
  });
});
