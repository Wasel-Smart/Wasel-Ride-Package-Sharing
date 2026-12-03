import { beforeEach, describe, expect, it, vi } from 'vitest';

const helpers = vi.hoisted(() => ({
  getDb: vi.fn(),
  mapProfileFromContext: vi.fn((context, stats) => ({ id: context.authUserId, ...stats })),
  mapTripRow: vi.fn((row, profile) => ({ id: row.trip_id, from: row.origin_city, to: row.destination_city, driver: profile })),
  mapBookingRow: vi.fn(row => ({ ...row, mapped: true })),
  buildTripNotes: vi.fn(data => String(data.note ?? '')),
  normalizePackageCapacity: vi.fn(value => value ?? 0),
  normalizeTripStatus: vi.fn(value => value === 'active' ? 'open' : value),
  toNumber: vi.fn((value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback),
}));
const userContext = vi.hoisted(() => ({
  buildUserContext: vi.fn(),
  ensureDriverForUser: vi.fn(),
  getLatestVerificationRecord: vi.fn(),
}));

vi.mock('../helpers.js', () => helpers);
vi.mock('../userContext', () => userContext);

import {
  createDirectBooking,
  createDirectTrip,
  deleteDirectTrip,
  getDirectDriverBookings,
  getDirectDriverTrips,
  getDirectProfile,
  getDirectTripBookings,
  getDirectTripById,
  getDirectUserBookings,
  getDirectVerificationRecord,
  searchDirectTrips,
  updateDirectBookingStatus,
  updateDirectProfile,
  updateDirectTrip,
} from '../trips';

const driver = {
  driver_id: 'driver-1',
  user_id: 'user-1',
  driver_status: 'approved',
  background_check_status: 'verified',
  verification_level: 'level_3',
  license_number: 'LIC-12345',
};
const context = {
  authUserId: 'auth-user-1',
  user: {
    id: 'user-1',
    auth_user_id: 'auth-user-1',
    email: 'user@example.com',
    full_name: 'Driver One',
    phone_number: '+962790000000',
    rating_as_driver: 4.8,
    verification_level: 'level_3',
  },
  wallet: { balance: 10, wallet_status: 'active' },
  verification: { verification_level: 'level_3' },
  driver,
};

function makeQuery(result: { data?: unknown; error?: unknown; count?: number }) {
  const calls: Array<[string, unknown[]]> = [];
  const query: Record<string, unknown> = { calls };
  for (const method of ['select', 'is', 'ilike', 'gte', 'lt', 'eq', 'in', 'order', 'abortSignal', 'update', 'insert', 'limit']) {
    query[method] = vi.fn((...args: unknown[]) => {
      calls.push([method, args]);
      return query;
    });
  }
  query.maybeSingle = vi.fn(() => Promise.resolve(result));
  query.single = vi.fn(() => Promise.resolve(result));
  query.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return query as unknown as {
    calls: Array<[string, unknown[]]>;
    maybeSingle: ReturnType<typeof vi.fn>;
    single: ReturnType<typeof vi.fn>;
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => unknown;
    [key: string]: unknown;
  };
}

function makeDb(results: Record<string, Array<{ data?: unknown; error?: unknown; count?: number }>>) {
  const from = vi.fn((table: string) => makeQuery(results[table]?.shift() ?? { data: [], error: null }));
  return { from };
}

const tripData = {
  from: 'Amman',
  to: 'Aqaba',
  date: '2026-12-20',
  time: '09:30',
  seats: 3,
  price: 12,
  gender: 'any',
  prayer: true,
  carModel: 'Toyota Camry',
  note: 'Prayer stop available',
  acceptsPackages: true,
  packageCapacity: 'medium' as const,
  packageNote: 'Small packages',
};
const tripRow = {
  trip_id: 'trip-1',
  driver_id: null,
  origin_city: 'Amman',
  destination_city: 'Aqaba',
  departure_time: '2026-12-20T09:30:00.000Z',
  available_seats: 3,
  price_per_seat: 12,
  trip_status: 'open',
  created_at: '2026-12-01T00:00:00.000Z',
};

describe('directSupabase trip and booking operations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    userContext.buildUserContext.mockResolvedValue(context);
    userContext.ensureDriverForUser.mockResolvedValue(driver);
    userContext.getLatestVerificationRecord.mockResolvedValue({ verification_level: 'level_3' });
    helpers.mapProfileFromContext.mockImplementation((ctx, stats) => ({ id: ctx.authUserId, ...stats }));
    helpers.mapTripRow.mockImplementation((row, profile) => ({ id: row.trip_id, from: row.origin_city, to: row.destination_city, driver: profile }));
    helpers.mapBookingRow.mockImplementation(row => ({ ...row, mapped: true }));
  });

  it('maps the canonical profile and returns its verification record', async () => {
    const db = makeDb({ trips: [{ data: [], count: 4, error: null }] });
    helpers.getDb.mockReturnValue(db as never);

    await expect(getDirectProfile('auth-user-1')).resolves.toMatchObject({
      id: 'auth-user-1',
      tripCount: 4,
      rating: 4.8,
    });
    await expect(getDirectVerificationRecord('auth-user-1')).resolves.toEqual(context.verification);
  });

  it('searches trips with optional filters and abort support', async () => {
    const query = makeQuery({ data: [], error: null });
    helpers.getDb.mockReturnValue({ from: vi.fn(() => query) } as never);
    const controller = new AbortController();

    await expect(searchDirectTrips('Amman', 'Aqaba', '2026-12-20', { seats: 2, signal: controller.signal }))
      .resolves.toEqual([]);
    expect(query.calls).toEqual(expect.arrayContaining([
      ['ilike', ['origin_city', '%Amman%']],
      ['ilike', ['destination_city', '%Aqaba%']],
      ['gte', ['departure_time', '2026-12-20T00:00:00']],
      ['lt', ['departure_time', '2026-12-20T23:59:59.999']],
      ['gte', ['available_seats', 2]],
      ['abortSignal', [controller.signal]],
    ]));

    controller.abort();
    await expect(searchDirectTrips(undefined, undefined, undefined, { signal: controller.signal })).resolves.toEqual([]);
  });

  it('propagates trip search and lookup errors and returns null for a missing trip', async () => {
    const failure = new Error('database unavailable');
    const searchQuery = makeQuery({ data: null, error: failure });
    helpers.getDb.mockReturnValue({ from: vi.fn(() => searchQuery) } as never);
    await expect(searchDirectTrips()).rejects.toThrow('database unavailable');

    const lookupQuery = makeQuery({ data: null, error: null });
    helpers.getDb.mockReturnValue({ from: vi.fn(() => lookupQuery) } as never);
    await expect(getDirectTripById('missing')).resolves.toBeNull();
  });

  it('loads driver trips only when a canonical driver record exists', async () => {
    userContext.buildUserContext.mockResolvedValueOnce({ ...context, driver: null });
    helpers.getDb.mockReturnValue(makeDb({}) as never);
    await expect(getDirectDriverTrips('user-1')).resolves.toEqual([]);

    const db = makeDb({ trips: [{ data: [tripRow], error: null }] });
    helpers.getDb.mockReturnValue(db as never);
    await expect(getDirectDriverTrips('user-1')).resolves.toEqual([
      { id: 'trip-1', from: 'Amman', to: 'Aqaba', driver: { id: 'auth-user-1', tripCount: 1 } },
    ]);
  });

  it('blocks trip publishing until the driver has approved documents and checks', async () => {
    userContext.ensureDriverForUser.mockResolvedValueOnce({
      ...driver,
      driver_status: 'pending',
      verification_level: 'level_1',
    });
    await expect(createDirectTrip('user-1', tripData)).rejects.toThrow('Driver approval is required');
    expect(helpers.getDb).not.toHaveBeenCalled();
  });

  it('creates an approved driver trip with normalized vehicle and package fields', async () => {
    const query = makeQuery({ data: tripRow, error: null });
    helpers.getDb.mockReturnValue({ from: vi.fn(() => query) } as never);

    await expect(createDirectTrip('user-1', tripData)).resolves.toMatchObject({
      id: 'trip-1',
      from: 'Amman',
      to: 'Aqaba',
    });
    const insert = query.calls.find(([method]) => method === 'insert');
    expect(insert?.[1][0]).toMatchObject({
      driver_id: 'driver-1',
      origin_city: 'Amman',
      destination_city: 'Aqaba',
      trip_status: 'open',
      allow_packages: true,
      package_capacity: 'medium',
      vehicle_make: 'Toyota',
      vehicle_model: 'Camry',
    });
  });

  it('updates only supplied trip fields and normalizes status and vehicle model', async () => {
    const query = makeQuery({ data: tripRow, error: null });
    helpers.getDb.mockReturnValue({ from: vi.fn(() => query) } as never);

    await expect(updateDirectTrip('trip-1', {
      from: 'Irbid',
      to: 'Zarqa',
      seats: 2,
      price: 9,
      carModel: 'Honda Civic',
      note: 'Updated note',
      status: 'active',
    })).resolves.toMatchObject({ id: 'trip-1' });
    const update = query.calls.find(([method]) => method === 'update');
    expect(update?.[1][0]).toMatchObject({
      origin_city: 'Irbid',
      destination_city: 'Zarqa',
      available_seats: 2,
      price_per_seat: 9,
      vehicle_make: 'Honda',
      vehicle_model: 'Civic',
      notes: 'Updated note',
      trip_status: 'open',
    });
  });

  it('soft-deletes a trip and propagates database failures', async () => {
    const query = makeQuery({ data: null, error: null });
    helpers.getDb.mockReturnValue({ from: vi.fn(() => query) } as never);
    await expect(deleteDirectTrip('trip-1')).resolves.toEqual({ success: true });
    expect(query.calls.find(([method]) => method === 'update')?.[1][0]).toMatchObject({
      trip_status: 'cancelled',
    });

    const failure = makeQuery({ data: null, error: new Error('write failed') });
    helpers.getDb.mockReturnValue({ from: vi.fn(() => failure) } as never);
    await expect(deleteDirectTrip('trip-1')).rejects.toThrow('write failed');
  });

  it('keeps booking creation and status mutations on the authenticated edge API', async () => {
    await expect(createDirectBooking({
      tripId: 'trip-1', userId: 'user-1', seatsRequested: 1,
    })).rejects.toThrow('authenticated edge API');
    await expect(updateDirectBookingStatus('booking-1', 'accepted')).rejects.toThrow('authenticated edge API');
  });

  it('loads passenger and trip bookings through read-only queries', async () => {
    const booking = { id: 'booking-1', trip_id: 'trip-1', passenger_id: 'user-1', seat_count: 1 };
    const db = makeDb({ bookings: [
      { data: [booking], error: null },
      { data: [booking], error: null },
    ] });
    helpers.getDb.mockReturnValue(db as never);

    await expect(getDirectUserBookings('user-1')).resolves.toEqual([{ ...booking, mapped: true }]);
    await expect(getDirectTripBookings('trip-1')).resolves.toEqual([{ ...booking, mapped: true }]);
  });

  it('returns driver bookings enriched with the trip pickup and dropoff cities', async () => {
    const booking = { id: 'booking-1', trip_id: 'trip-1', passenger_id: 'user-2' };
    const db = makeDb({
      trips: [{ data: [{ trip_id: 'trip-1', origin_city: 'Amman', destination_city: 'Aqaba' }], error: null }],
      bookings: [{ data: [booking], error: null }],
    });
    helpers.getDb.mockReturnValue(db as never);

    await expect(getDirectDriverBookings('user-1')).resolves.toEqual([
      {
        ...booking,
        pickup_location: 'Amman',
        dropoff_location: 'Aqaba',
        mapped: true,
      },
    ]);
  });

  it('rejects role and verification changes through the self-service profile update', async () => {
    await expect(updateDirectProfile('user-1', { role: 'admin' })).rejects.toThrow(
      'trusted server workflow',
    );
    expect(userContext.buildUserContext).not.toHaveBeenCalled();
  });
});
