import { beforeEach, describe, expect, it, vi } from 'vitest';

const database = vi.hoisted(() => {
  const state = {
    selectResult: { data: null as unknown, error: null as unknown },
    updateResult: { error: null as unknown },
    insertResult: { error: null as unknown },
    queries: [] as Array<{ table: string; query: Record<string, unknown> }>,
    lastInsert: null as unknown,
    lastUpdate: null as unknown,
  };

  const supabase = {
    from: vi.fn((table: string) => {
      let operation = 'select';
      const query: Record<string, any> = {
        select: vi.fn(() => {
          operation = 'select';
          return query;
        }),
        eq: vi.fn(() => operation === 'update' ? Promise.resolve(state.updateResult) : query),
        maybeSingle: vi.fn(() => Promise.resolve(state.selectResult)),
        update: vi.fn((payload: unknown) => {
          operation = 'update';
          state.lastUpdate = payload;
          return query;
        }),
        insert: vi.fn((payload: unknown) => {
          state.lastInsert = payload;
          return Promise.resolve(state.insertResult);
        }),
      };
      state.queries.push({ table, query });
      return query;
    }),
  };

  return { state, supabase };
});

vi.mock('../../src/utils/supabase/client', () => ({
  supabase: database.supabase,
}));

import {
  buildTripNotes,
  buildTrustLikeUser,
  creditWalletBalance,
  ensureBookingEligibility,
  formatDate,
  formatTime,
  getDb,
  getWalletByCanonicalUserId,
  mapBookingRow,
  mapCanonicalRole,
  mapProfileFromContext,
  mapTripRow,
  normalizeBookingStatus,
  normalizePackageCapacity,
  normalizeTripStatus,
  packageSizeFromWeight,
  toNumber,
} from '../../src/services/directSupabase/helpers';

beforeEach(() => {
  database.state.selectResult = { data: null, error: null };
  database.state.updateResult = { error: null };
  database.state.insertResult = { error: null };
  database.state.queries.length = 0;
  database.state.lastInsert = null;
  database.state.lastUpdate = null;
  database.supabase.from.mockClear();
});

describe('direct Supabase scalar and date helpers', () => {
  it('returns a database client and converts numeric inputs safely', () => {
    expect(getDb()).toBe(database.supabase);
    expect(toNumber('12.5', 0)).toBe(12.5);
    expect(toNumber('not-a-number', 7)).toBe(7);
    expect(toNumber(null, 3)).toBe(0);
  });

  it('formats valid and invalid time strings without throwing', () => {
    expect(formatTime('2026-12-03T09:45:00.000Z')).toBe('09:45');
    expect(formatTime('08:30 local')).toBe('08:30');
    expect(formatTime('tomorrow morning')).toBe('tomorrow morning');
    expect(formatTime(null)).toBe('');
  });

  it('formats valid dates and falls back for empty or malformed values', () => {
    expect(formatDate('2026-12-03T09:45:00.000Z', 'fallback')).toBe('2026-12-03');
    expect(formatDate('not-a-date-value', 'fallback')).toBe('not-a-date');
    expect(formatDate('', 'fallback')).toBe('fallback');
  });

  it('maps legacy roles to canonical roles', () => {
    expect(mapCanonicalRole('rider')).toBe('passenger');
    expect(mapCanonicalRole('both')).toBe('driver');
    expect(mapCanonicalRole('admin')).toBe('admin');
    expect(mapCanonicalRole(null)).toBeNull();
  });
});

describe('canonical user and trust mapping', () => {
  const context = {
    authUserId: 'auth-user-1',
    user: {
      id: 'canonical-user-1',
      auth_user_id: 'auth-user-1',
      email: 'driver@example.com',
      full_name: 'Wasel Driver',
      role: 'driver',
      phone_number: '+962790000000',
      phone_verified_at: '2026-01-01T00:00:00.000Z',
      email_verified_at: null,
      verification_level: 'level_3',
      rating_as_driver: 4.8,
      avatar_url: 'https://example.com/avatar.png',
      two_factor_enabled: true,
      created_at: '2025-01-01T00:00:00.000Z',
    },
    wallet: { balance: '35.5', wallet_status: 'active' },
    verification: { verification_level: 'level_3' },
    driver: {
      driver_id: 'driver-1',
      user_id: 'canonical-user-1',
      driver_status: 'approved',
      background_check_status: 'verified',
      verification_level: 'level_3',
      license_number: 'DL-12345',
    },
  };

  it('maps verified driver identity, wallet, profile and trip statistics', () => {
    const profile = mapProfileFromContext(context, { tripCount: 12, rating: 4.9 });

    expect(profile).toMatchObject({
      id: 'auth-user-1',
      canonical_user_id: 'canonical-user-1',
      full_name: 'Wasel Driver',
      role: 'driver',
      wallet_balance: 35.5,
      rating: 4.9,
      total_trips: 12,
      verified: true,
      id_verified: true,
      verification_level: 'level_3',
      phone_verified: true,
      two_factor_enabled: true,
    });
  });

  it('does not label a driver verified unless all approval checks pass', () => {
    const unapproved = {
      ...context,
      driver: { ...context.driver, driver_status: 'pending' },
    };

    expect(mapProfileFromContext(unapproved).verified).toBe(false);
  });

  it('builds the trust capability context and normalizes role and wallet status', () => {
    const profile = mapProfileFromContext(context, { tripCount: 3, rating: 4.5 });
    const trustUser = buildTrustLikeUser(profile);

    expect(trustUser).toMatchObject({
      role: 'driver',
      verificationLevel: 'level_3',
      driverStatus: 'approved',
      verified: true,
      walletStatus: 'active',
      phoneVerified: true,
      emailVerified: false,
    });
    expect(trustUser.trustScore).toBeGreaterThanOrEqual(0);
  });

  it('rejects booking when the phone is not verified or the wallet is frozen', () => {
    const unverified = {
      id: 'user-1',
      phone_verified: false,
      role: 'rider',
      wallet_status: 'active',
    } as never;
    expect(() => ensureBookingEligibility(unverified)).toThrow('Booking requires a verified phone number.');

    const frozen = {
      id: 'user-1',
      phone_verified: true,
      role: 'rider',
      wallet_status: 'frozen',
    } as never;
    expect(() => ensureBookingEligibility(frozen)).toThrow();
  });
});

describe('trip and booking row normalization', () => {
  it('maps a canonical trip row with driver profile information', () => {
    const result = mapTripRow({
      trip_id: 'trip-1',
      origin_city: 'Amman',
      destination_city: 'Aqaba',
      departure_time: '2026-12-10T07:30:00.000Z',
      available_seats: '3',
      price_per_seat: '12.5',
      created_at: '2026-12-01T00:00:00.000Z',
    } as never, {
      id: 'driver-1',
      full_name: 'Driver Name',
      rating_as_driver: '4.9',
      verified: true,
    } as never);

    expect(result).toMatchObject({
      id: 'trip-1',
      from: 'Amman',
      to: 'Aqaba',
      date: '2026-12-10',
      time: '07:30',
      seats: 3,
      price: 12.5,
      driver: { id: 'driver-1', name: 'Driver Name', rating: 4.9, verified: true },
    });
  });

  it('builds notes only from selected trip preferences', () => {
    expect(buildTripNotes({} as never)).toBeNull();
    expect(buildTripNotes({
      note: '  Window seat  ',
      acceptsPackages: true,
      packageCapacity: 'large',
      packageNote: ' Fragile items ',
      gender: 'women',
      prayer: true,
    } as never)).toBe('Window seat\nPackages enabled (large): Fragile items\nPreference: women\nPrayer stop requested');
  });

  it('normalizes booking and trip status values', () => {
    expect(normalizeBookingStatus('accepted')).toBe('confirmed');
    expect(normalizeBookingStatus('rejected')).toBe('cancelled');
    expect(normalizeBookingStatus('pending_payment')).toBe('pending');
    expect(normalizeBookingStatus(null)).toBe('pending');
    expect(normalizeBookingStatus('confirmed')).toBe('confirmed');

    expect(normalizeTripStatus('active')).toBe('open');
    expect(normalizeTripStatus('published')).toBe('open');
    expect(normalizeTripStatus(null)).toBe('draft');
    expect(normalizeTripStatus('completed')).toBe('completed');
  });

  it('normalizes package capacity and package weight thresholds', () => {
    expect(normalizePackageCapacity('small')).toBe(1);
    expect(normalizePackageCapacity('medium')).toBe(2);
    expect(normalizePackageCapacity('large')).toBe(3);
    expect(normalizePackageCapacity(undefined)).toBe(0);

    expect(packageSizeFromWeight(1)).toBe('small');
    expect(packageSizeFromWeight(5)).toBe('medium');
    expect(packageSizeFromWeight(12)).toBe('large');
    expect(packageSizeFromWeight(12.1)).toBe('extra_large');
  });

  it('maps booking numeric values and legacy status fields', () => {
    const booking = mapBookingRow({
      id: 'old-id',
      booking_id: 'booking-1',
      seats_requested: '2',
      seat_number: null,
      amount: '24',
      total_price: '20',
      price_per_seat: '12',
      status: 'accepted',
    } as never);

    expect(booking).toMatchObject({
      id: 'booking-1',
      booking_id: 'booking-1',
      seats_requested: 2,
      seat_number: 1,
      amount: 24,
      total_price: 24,
      price_per_seat: 12,
      status: 'confirmed',
      booking_status: 'confirmed',
    });
  });
});

describe('wallet persistence helpers', () => {
  it('loads a wallet by canonical user ID and propagates database errors', async () => {
    const wallet = { wallet_id: 'wallet-1', user_id: 'user-1', balance: 10 };
    database.state.selectResult = { data: wallet, error: null };

    await expect(getWalletByCanonicalUserId('user-1')).resolves.toEqual(wallet);
    expect(database.supabase.from).toHaveBeenCalledWith('wallets');

    database.state.selectResult = { data: null, error: new Error('database unavailable') };
    await expect(getWalletByCanonicalUserId('user-1')).rejects.toThrow('database unavailable');
  });

  it('credits an existing wallet while preserving a non-negative pending balance', async () => {
    database.state.selectResult = {
      data: { wallet_id: 'wallet-1', user_id: 'user-1', balance: '10', pending_balance: '-4', wallet_status: null },
      error: null,
    };

    await expect(creditWalletBalance('user-1', 5)).resolves.toBeUndefined();

    expect(database.state.lastUpdate).toEqual({
      balance: 15,
      pending_balance: 0,
      wallet_status: 'active',
    });
  });

  it('creates a wallet when no canonical wallet exists and propagates write errors', async () => {
    database.state.selectResult = { data: null, error: null };

    await expect(creditWalletBalance('user-2', 25)).resolves.toBeUndefined();
    expect(database.state.lastInsert).toEqual({
      user_id: 'user-2',
      balance: 25,
      pending_balance: 0,
      wallet_status: 'active',
      currency_code: 'JOD',
    });

    database.state.insertResult = { error: new Error('insert failed') };
    await expect(creditWalletBalance('user-3', 7)).rejects.toThrow('insert failed');
  });

  it('propagates errors when an existing wallet update fails', async () => {
    database.state.selectResult = {
      data: { wallet_id: 'wallet-2', user_id: 'user-4', balance: 1, pending_balance: 0 },
      error: null,
    };
    database.state.updateResult = { error: new Error('update failed') };

    await expect(creditWalletBalance('user-4', 2)).rejects.toThrow('update failed');
  });
});
