import { beforeEach, describe, expect, it, vi } from 'vitest';

const workflow = vi.hoisted(() => ({
  mode: 'fallback' as 'fallback' | 'edge',
  runBackendWorkflow: vi.fn(),
  requestEdgeJson: vi.fn(),
  hasConfiguredEdgeTransport: vi.fn(),
}));

const direct = vi.hoisted(() => ({
  calculateDirectPrice: vi.fn(),
  createDirectTrip: vi.fn(),
  deleteDirectTrip: vi.fn(),
  getDirectDriverTrips: vi.fn(),
  getDirectTripById: vi.fn(),
  searchDirectTrips: vi.fn(),
  updateDirectTrip: vi.fn(),
}));

vi.mock('../../src/services/backendWorkflow', () => workflow);
vi.mock('../../src/services/directSupabase', () => direct);

import { tripsAPI, type TripCreatePayload, type TripSearchResult } from '../../src/services/trips';

const trip: TripSearchResult = {
  id: 'trip-1',
  from: 'Amman',
  to: 'Aqaba',
  date: '2026-12-10',
  time: '08:00',
  seats: 3,
  price: 12,
  driver: { id: 'driver-1', name: 'Driver', rating: 4.9, verified: true },
};

const payload: TripCreatePayload = {
  from: 'Amman',
  to: 'Aqaba',
  date: '2026-12-10',
  time: '08:00',
  seats: 3,
  price: 12,
  acceptsPackages: true,
  packageCapacity: 'small',
};

beforeEach(() => {
  workflow.mode = 'fallback';
  workflow.runBackendWorkflow.mockReset();
  workflow.requestEdgeJson.mockReset();
  workflow.hasConfiguredEdgeTransport.mockReset();
  workflow.hasConfiguredEdgeTransport.mockReturnValue(true);
  workflow.runBackendWorkflow.mockImplementation(async (options: {
    edge: (context: { userId: string; token: string }) => Promise<unknown>;
    fallback?: (context: { userId: string; token: string }) => Promise<unknown>;
  }) => workflow.mode === 'edge'
    ? options.edge({ userId: 'user-1', token: 'test-token' })
    : options.fallback?.({ userId: 'user-1', token: 'test-token' }));
  workflow.requestEdgeJson.mockResolvedValue(trip);

  Object.values(direct).forEach(mock => mock.mockReset());
  direct.createDirectTrip.mockResolvedValue(trip);
  direct.searchDirectTrips.mockResolvedValue([trip]);
  direct.getDirectTripById.mockResolvedValue(trip);
  direct.getDirectDriverTrips.mockResolvedValue([trip]);
  direct.updateDirectTrip.mockResolvedValue(trip);
  direct.deleteDirectTrip.mockResolvedValue({ success: true });
  direct.calculateDirectPrice.mockResolvedValue({ price: 12, currency: 'JOD' });
});

describe('tripsAPI fallback workflows', () => {
  it('creates a trip through the authenticated direct fallback', async () => {
    await expect(tripsAPI.createTrip(payload)).resolves.toEqual(trip);
    expect(direct.createDirectTrip).toHaveBeenCalledWith('user-1', payload);
    expect(workflow.runBackendWorkflow).toHaveBeenCalledWith(expect.objectContaining({
      operation: 'Trip creation',
      authMode: 'required',
      fallbackPolicy: 'always',
      operationType: 'write',
    }));
  });

  it('searches direct trips and accepts optional filters', async () => {
    await expect(tripsAPI.searchTrips('Amman', 'Aqaba', '2026-12-10', 2)).resolves.toEqual([trip]);
    expect(direct.searchDirectTrips).toHaveBeenCalledWith('Amman', 'Aqaba', '2026-12-10', 2);
  });

  it('searches without optional filters', async () => {
    await expect(tripsAPI.searchTrips()).resolves.toEqual([trip]);
    expect(direct.searchDirectTrips).toHaveBeenCalledWith(undefined, undefined, undefined, undefined);
  });

  it('returns a direct trip and rejects an unknown trip', async () => {
    await expect(tripsAPI.getTripById('trip-1')).resolves.toEqual(trip);
    direct.getDirectTripById.mockResolvedValueOnce(null);
    await expect(tripsAPI.getTripById('missing')).rejects.toThrow('Failed to fetch trip');
  });

  it('loads trips for the authenticated driver', async () => {
    await expect(tripsAPI.getDriverTrips()).resolves.toEqual([trip]);
    expect(direct.getDirectDriverTrips).toHaveBeenCalledWith('user-1');
  });

  it('updates and deletes trips through the direct fallback', async () => {
    await expect(tripsAPI.updateTrip('trip-1', { status: 'completed' })).resolves.toEqual(trip);
    expect(direct.updateDirectTrip).toHaveBeenCalledWith('trip-1', { status: 'completed' });

    await expect(tripsAPI.deleteTrip('trip-1')).resolves.toEqual({ success: true });
    expect(direct.deleteDirectTrip).toHaveBeenCalledWith('trip-1');
  });

  it('publishes a trip by changing its direct status to active', async () => {
    await expect(tripsAPI.publishTrip('trip-1')).resolves.toEqual({ success: true });
    expect(direct.updateDirectTrip).toHaveBeenCalledWith('trip-1', { status: 'active' });
  });

  it('calculates passenger and package prices through the direct fallback', async () => {
    await expect(tripsAPI.calculatePrice('passenger', undefined, 120, 10))
      .resolves.toEqual({ price: 12, currency: 'JOD' });
    await expect(tripsAPI.calculatePrice('package', 4, 80, 7))
      .resolves.toEqual({ price: 12, currency: 'JOD' });
    expect(direct.calculateDirectPrice).toHaveBeenNthCalledWith(1, 'passenger', undefined, 120, 10);
    expect(direct.calculateDirectPrice).toHaveBeenNthCalledWith(2, 'package', 4, 80, 7);
  });
});

describe('tripsAPI Edge Function workflows', () => {
  beforeEach(() => {
    workflow.mode = 'edge';
  });

  it('creates trips through the authenticated edge endpoint', async () => {
    await tripsAPI.createTrip(payload);
    expect(workflow.requestEdgeJson).toHaveBeenCalledWith(expect.objectContaining({
      path: '/trips',
      method: 'POST',
      authMode: 'required',
      body: payload,
      operation: 'Failed to create trip',
    }));
  });

  it('builds a URL-encoded public trip search request', async () => {
    workflow.requestEdgeJson.mockResolvedValue([trip]);
    await expect(tripsAPI.searchTrips('Amman & Zarqa', 'Aqaba', '2026-12-10', 2)).resolves.toEqual([trip]);
    const options = workflow.requestEdgeJson.mock.calls[0]![0];
    expect(options.path).toContain('/trips/search?');
    expect(new URLSearchParams(options.path.split('?')[1]).get('from')).toBe('Amman & Zarqa');
    expect(new URLSearchParams(options.path.split('?')[1]).get('to')).toBe('Aqaba');
    expect(options.authMode).toBe('public');
  });

  it('loads a public trip by ID', async () => {
    await tripsAPI.getTripById('trip-1');
    expect(workflow.requestEdgeJson).toHaveBeenCalledWith(expect.objectContaining({
      path: '/trips/trip-1',
      authMode: 'public',
      operation: 'Failed to fetch trip',
    }));
  });

  it('loads the authenticated driver trips endpoint', async () => {
    workflow.requestEdgeJson.mockResolvedValue([trip]);
    await tripsAPI.getDriverTrips();
    expect(workflow.requestEdgeJson).toHaveBeenCalledWith(expect.objectContaining({
      path: '/trips/user/user-1',
      authMode: 'required',
      operation: 'Failed to fetch driver trips',
    }));
  });

  it('updates, deletes and publishes through their edge endpoints', async () => {
    await tripsAPI.updateTrip('trip-1', { status: 'cancelled' });
    expect(workflow.requestEdgeJson).toHaveBeenNthCalledWith(1, expect.objectContaining({
      path: '/trips/trip-1',
      method: 'PUT',
      body: { status: 'cancelled' },
    }));

    workflow.requestEdgeJson.mockResolvedValueOnce({ success: true });
    await tripsAPI.deleteTrip('trip-1');
    expect(workflow.requestEdgeJson).toHaveBeenNthCalledWith(2, expect.objectContaining({
      path: '/trips/trip-1',
      method: 'DELETE',
    }));

    workflow.requestEdgeJson.mockResolvedValueOnce({ success: true });
    await tripsAPI.publishTrip('trip-1');
    expect(workflow.requestEdgeJson).toHaveBeenNthCalledWith(3, expect.objectContaining({
      path: '/trips/trip-1/publish',
      method: 'POST',
    }));
  });

  it('calculates prices through the public edge endpoint without a user bearer token', async () => {
    workflow.requestEdgeJson.mockResolvedValue({ price: 15, currency: 'JOD' });
    await expect(tripsAPI.calculatePrice('package', 5, 80, 10))
      .resolves.toEqual({ price: 15, currency: 'JOD' });
    expect(workflow.requestEdgeJson).toHaveBeenCalledWith(expect.objectContaining({
      path: '/trips/calculate-price',
      method: 'POST',
      authMode: 'public',
      body: { type: 'package', weight: 5, distance_km: 80, base_price: 10 },
    }));
  });
});
