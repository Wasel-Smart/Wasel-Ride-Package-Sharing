import { act, renderHook, waitFor } from '@testing-library/react-native';

import { buildCorridor, useDashboardData, type CorridorSnapshot } from './useDashboardData';

const mockGet = jest.fn();
const mockSearchTrips = jest.fn();
jest.mock('../../lib/api', () => ({ apiClient: { get: (...a: unknown[]) => mockGet(...a) } }), { virtual: true });
jest.mock(
  '../../services/ride',
  () => ({ rideLifecycle: { searchTrips: (...a: unknown[]) => mockSearchTrips(...a) } }),
  { virtual: true },
);

const BASE: CorridorSnapshot = {
  seatsAvailable: null,
  seatsTotal: 4,
  cargoKg: null,
  pricePerSeatJod: null,
  highDemand: false,
};

describe('buildCorridor', () => {
  it('returns the base snapshot when there is no live trip', () => {
    expect(buildCorridor(BASE, null)).toBe(BASE);
  });

  it('copies seats and price from the live trip', () => {
    const c = buildCorridor(BASE, { seats: 3, price: 22 });
    expect(c.seatsAvailable).toBe(3);
    expect(c.pricePerSeatJod).toBe(22);
  });

  it('flags high demand only when a seat is already taken', () => {
    expect(buildCorridor(BASE, { seats: 3, price: 22 }).highDemand).toBe(true);
    expect(buildCorridor(BASE, { seats: 4, price: 22 }).highDemand).toBe(false);
  });
});

describe('useDashboardData', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSearchTrips.mockResolvedValue([]);
    mockGet.mockResolvedValue({ data: {} });
  });

  it('makes no network calls while offline', async () => {
    await renderHook(() => useDashboardData(false));
    expect(mockSearchTrips).not.toHaveBeenCalled();
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('loads the live trip and derives corridor state', async () => {
    mockSearchTrips.mockResolvedValue([{ seats: 2, price: 25 }]);
    const { result } = await renderHook(() => useDashboardData(true));
    await waitFor(() => expect(result.current.corridor.seatsAvailable).toBe(2));
    expect(result.current.corridor.pricePerSeatJod).toBe(25);
    expect(result.current.corridor.highDemand).toBe(true);
  });

  it('counts unread notifications (both read flags) and corridors from the snapshot', async () => {
    mockGet.mockImplementation(async (path: string) =>
      path === 'notifications'
        ? { data: { notifications: [{ read: false }, { is_read: false }, { read: true }, { is_read: true }] } }
        : { data: { corridors: [{}, {}, {}, {}, {}] } },
    );
    const { result } = await renderHook(() => useDashboardData(true));
    // sample value in dev is 3, so waiting for 2 proves the real count was applied
    await waitFor(() => expect(result.current.metrics.unreadNotifications).toBe(2));
    expect(result.current.metrics.pressureLane?.corridors).toBe(5);
  });

  it('a real zero unread count overrides the dev sample value', async () => {
    mockGet.mockImplementation(async (path: string) =>
      path === 'notifications' ? { data: { notifications: [{ read: true }] } } : { data: {} },
    );
    const { result } = await renderHook(() => useDashboardData(true));
    await waitFor(() => expect(result.current.metrics.unreadNotifications).toBe(0));
  });

  it('survives failing endpoints without throwing', async () => {
    mockSearchTrips.mockRejectedValue(new Error('down'));
    mockGet.mockRejectedValue(new Error('down'));
    const { result } = await renderHook(() => useDashboardData(true));
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.trip).toBeNull();
  });
});
