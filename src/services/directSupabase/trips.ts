// ─── Trip & booking operations ───────────────────────────────────────────────

import {
  getDb,
  mapProfileFromContext,
  mapTripRow,
  mapBookingRow,
  buildTripNotes,
  normalizePackageCapacity,
  normalizeTripStatus,
  toNumber,
} from './helpers.js';
import { buildUserContext, ensureDriverForUser, getLatestVerificationRecord } from './userContext';
import type {
  DriverRow,
  RawBooking,
  RawProfile,
  TripRow,
  UserContext,
  UserRow,
  WalletRow,
} from './types';
import type { TripCreatePayload, TripSearchResult, TripUpdatePayload } from '../trips';

const TRIP_COLUMNS = 'id, driver_id, origin, destination, departure_date, departure_time, available_seats, price_per_seat, status, allow_packages, package_slots_remaining, vehicle_make, vehicle_model, notes, created_at';

function getDriverId(driver: DriverRow | null | undefined): string {
  return String(driver?.id ?? driver?.driver_id ?? '');
}

function toDatabaseTripStatus(status: string): string {
  return status === 'open' || status === 'active' ? 'published' : status;
}

async function getTripCountForDriver(driverId?: string | null): Promise<number> {
  if (!driverId) {return 0;}
  const db = getDb();
  const { count, error } = await db
    .from('trips')
    .select('id', { count: 'exact', head: true })
    .eq('driver_id', driverId);
  if (error) {return 0;}
  return toNumber(count, 0);
}

async function fetchProfilesByDriverIds(driverIds: string[]): Promise<Record<string, RawProfile>> {
  const uniqueIds = Array.from(new Set(driverIds.filter(Boolean)));
  if (uniqueIds.length === 0) {return {};}

  const db = getDb();
  const { data: driverRows, error } = await db.from('drivers').select('*').in('id', uniqueIds);
  if (error || !Array.isArray(driverRows) || driverRows.length === 0) {return {};}

  const { data: users } = await db.from('users').select('*').in('auth_user_id', uniqueIds);
  const userByAuthId = new Map<string, UserRow>(
    (Array.isArray(users) ? users : []).map((u: UserRow) => [String(u.auth_user_id ?? ''), u]),
  );
  const canonicalByProfileId = new Map<string, string>(
    Array.from(userByAuthId.values()).map(user => [String(user.auth_user_id ?? user.id), user.id]),
  );
  const profileIds = Array.from(canonicalByProfileId.keys());
  const { data: wallets } = await db
    .from('wallets')
    .select('id, user_id, balance, currency, is_active')
    .in('user_id', profileIds);

  const userMap = new Map<string, UserRow>(
    Array.from(userByAuthId.values()).map((u: UserRow) => [u.id, u]),
  );
  const walletMap = new Map<string, WalletRow>(
    (Array.isArray(wallets) ? wallets : []).map((w: WalletRow) => [
      canonicalByProfileId.get(String(w.user_id)) ?? String(w.user_id),
      {
        ...w,
        wallet_id: String(w.id ?? ''),
        wallet_status: w.is_active === false ? 'frozen' : 'active',
        currency_code: String(w.currency ?? 'JOD'),
        pending_balance: 0,
      },
    ]),
  );

  const resultEntries = await Promise.all(
    (driverRows as DriverRow[]).map(async driver => {
      const driverId = String(driver.id ?? driver.driver_id ?? '');
      const user = userByAuthId.get(driverId) ?? (driver.user_id ? userMap.get(driver.user_id) : undefined);
      if (!user) {return null;}
      const verification = await getLatestVerificationRecord(user.id).catch(() => null);
      const tripCount = await getTripCountForDriver(driverId).catch(() => 0);
      const context: UserContext = {
        user,
        wallet: walletMap.get(user.id) ?? null,
        verification,
        driver,
        authUserId: user.auth_user_id ?? driverId,
      };
      return [driverId, mapProfileFromContext(context, { tripCount })] as const;
    }),
  );

  return resultEntries.reduce((acc: Record<string, RawProfile>, entry) => {
    if (entry) {acc[entry[0]] = entry[1];}
    return acc;
  }, {});
}

// ── Public trip queries ───────────────────────────────────────────────────────

export async function getDirectProfile(userId: string): Promise<RawProfile | null> {
  const context = await buildUserContext(userId);
  const tripCount = await getTripCountForDriver(getDriverId(context.driver)).catch(() => 0);
  const rating = toNumber(context.user.rating_as_driver ?? context.user.rating, 5);
  return mapProfileFromContext(context, { tripCount, rating });
}

export async function getDirectVerificationRecord(userId: string) {
  const context = await buildUserContext(userId);
  return context.verification;
}

export async function updateDirectProfile(userId: string, updates: Record<string, unknown>) {
  const selfServiceFields = new Set([
    'email',
    'full_name',
    'phone',
    'phone_number',
    'avatar_url',
  ]);
  if (Object.keys(updates).some(field => !selfServiceFields.has(field))) {
    throw new Error('This profile change requires a trusted server workflow.');
  }

  // For new users the canonical row may not exist yet. Seed it from auth metadata
  // so ensureCanonicalUser can create it, then proceed with the update.
  let context;
  try {
    context = await buildUserContext(userId, {
      email: typeof updates.email === 'string' ? updates.email : null,
      full_name: typeof updates.full_name === 'string' ? updates.full_name : null,
      phone_number:
        typeof updates.phone_number === 'string'
          ? updates.phone_number
          : typeof updates.phone === 'string'
            ? updates.phone
            : null,
    });
  } catch (seedError) {
    // If the canonical user row still can’t be created (e.g. missing required
    // fields), surface a clear message rather than a generic DB error.
    const message = seedError instanceof Error ? seedError.message : String(seedError);
    if (message.includes('incomplete') || message.includes('required')) {
      throw new Error(
        'Your profile is missing required information. Please complete your account setup.',
        { cause: seedError },
      );
    }
    throw seedError;
  }

  const db = getDb();
  // This client fallback only persists ordinary self-service profile fields.
  // Roles, verification state, and wallet data are changed through trusted APIs.
  const userPatch: Record<string, unknown> = {};

  if (typeof updates.email === 'string') {userPatch.email = updates.email.trim();}
  if (typeof updates.full_name === 'string') {userPatch.full_name = updates.full_name.trim();}
  if (typeof updates.phone_number === 'string') {
    userPatch.phone_number = updates.phone_number.trim();
  }
  if (typeof updates.phone === 'string') {userPatch.phone_number = updates.phone.trim();}
  if (
    typeof userPatch.phone_number === 'string' &&
    userPatch.phone_number !== String(context.user.phone_number ?? '').trim()
  ) {
    userPatch.phone_verified_at = null;
  }
  if (typeof updates.avatar_url === 'string') {userPatch.avatar_url = updates.avatar_url;}

  if (Object.keys(userPatch).length > 0) {
    const { error } = await db.from('users').update(userPatch).eq('id', context.user.id);
    if (error) {throw error;}
  }
  return getDirectProfile(userId);
}

export async function searchDirectTrips(
  from?: string,
  to?: string,
  date?: string,
  seatsOrOptions?: number | { seats?: number; signal?: AbortSignal },
): Promise<TripSearchResult[]> {
  const seats = typeof seatsOrOptions === 'number' ? seatsOrOptions : seatsOrOptions?.seats;
  const signal = typeof seatsOrOptions === 'number' ? undefined : seatsOrOptions?.signal;
  const db = getDb();
  let query = db
    .from('trips')
    .select(
      TRIP_COLUMNS,
    )
    .is('deleted_at', null);

  if (from) {query = query.ilike('origin', `%${from}%`);}
  if (to) {query = query.ilike('destination', `%${to}%`);}
  if (date)
    {query = query.eq('departure_date', date);}
  if (seats) {query = query.gte('available_seats', seats);}
  query = query.in('status', ['published', 'in-progress']).order('departure_date');
  if (signal) {query = query.abortSignal(signal);}

  const { data, error } = await query;
  if (error) {throw error;}

  const rows = (Array.isArray(data) ? data : []) as TripRow[];
  if (signal?.aborted) {return [];}
  const profiles = await fetchProfilesByDriverIds(rows.map(r => String(r.driver_id ?? '')));
  return rows.map(row => mapTripRow(row, profiles[String(row.driver_id ?? '')] ?? null));
}

export async function getDirectTripById(tripId: string): Promise<TripSearchResult | null> {
  const db = getDb();
  const { data, error } = await db
    .from('trips')
    .select(
      TRIP_COLUMNS,
    )
    .eq('id', tripId)
    .maybeSingle();
  if (error) {throw error;}
  if (!data) {return null;}
  const profiles = await fetchProfilesByDriverIds([String((data as TripRow).driver_id ?? '')]);
  return mapTripRow(data as TripRow, profiles[String((data as TripRow).driver_id ?? '')] ?? null);
}

export async function getDirectDriverTrips(userId: string): Promise<TripSearchResult[]> {
  const context = await buildUserContext(userId);
  const driver = await ensureDriverForUser(context);
  const driverId = getDriverId(driver);
  const db = getDb();
  const { data, error } = await db
    .from('trips')
    .select(
      TRIP_COLUMNS,
    )
    .eq('driver_id', driverId)
    .order('departure_date', { ascending: false });
  if (error) {throw error;}
  const rows = (Array.isArray(data) ? data : []) as TripRow[];
  const profile = mapProfileFromContext(context, { tripCount: rows.length });
  return rows.map(row => mapTripRow(row, profile));
}

export async function createDirectTrip(
  userId: string,
  tripData: TripCreatePayload,
): Promise<TripSearchResult> {
  const context = await buildUserContext(userId);
  const driver = await ensureDriverForUser(context);
  const db = getDb();
  const vehicleParts = (tripData.carModel ?? '').trim().split(/\s+/).filter(Boolean);
  const [vehicleMake = null, ...vehicleRest] = vehicleParts;
  const departureTime = `${tripData.time}:00`;

  const { data, error } = await db
    .from('trips')
    .insert({
      driver_id: getDriverId(driver),
      user_id: context.authUserId,
      from_location: tripData.from,
      to_location: tripData.to,
      origin: tripData.from,
      destination: tripData.to,
      departure_date: tripData.date,
      departure_time: departureTime,
      total_seats: tripData.seats,
      available_seats: tripData.seats,
      price_per_seat: tripData.price,
      status: 'published',
      allow_packages: Boolean(tripData.acceptsPackages),
      package_slots_remaining: tripData.acceptsPackages ? normalizePackageCapacity(tripData.packageCapacity) : 0,
      vehicle_make: vehicleMake,
      vehicle_model: vehicleRest.length > 0 ? vehicleRest.join(' ') : (tripData.carModel ?? null),
      notes: buildTripNotes(tripData),
    })
    .select(
      TRIP_COLUMNS,
    )
    .single();
  if (error) {throw error;}
  return mapTripRow(data as TripRow, mapProfileFromContext(context));
}

export async function updateDirectTrip(
  tripId: string,
  updates: TripUpdatePayload,
): Promise<TripSearchResult> {
  const db = getDb();
  const payload: Record<string, unknown> = {};

  if (updates.from) {payload.origin = updates.from; payload.from_location = updates.from;}
  if (updates.to) {payload.destination = updates.to; payload.to_location = updates.to;}
  if (updates.date || updates.time) {
    const current = await getDirectTripById(tripId);
    const date = updates.date ?? current?.date ?? new Date().toISOString().slice(0, 10);
    const time = updates.time ?? current?.time ?? '08:00';
    payload.departure_date = date;
    payload.departure_time = `${time}:00`;
  }
  if (typeof updates.seats === 'number') {payload.available_seats = updates.seats;}
  if (typeof updates.price === 'number') {payload.price_per_seat = updates.price;}
  if (updates.carModel !== undefined) {
    const parts = String(updates.carModel ?? '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const [make = null, ...rest] = parts;
    payload.vehicle_make = make;
    payload.vehicle_model = rest.length > 0 ? rest.join(' ') : (updates.carModel ?? null);
  }
  if (updates.note !== undefined) {payload.notes = updates.note;}
  if (updates.status) {payload.status = toDatabaseTripStatus(normalizeTripStatus(updates.status));}

  const { data, error } = await db
    .from('trips')
    .update(payload)
    .eq('id', tripId)
    .select(TRIP_COLUMNS)
    .single();
  if (error) {throw error;}

  const profiles = await fetchProfilesByDriverIds([String((data as TripRow).driver_id ?? '')]);
  return mapTripRow(data as TripRow, profiles[String((data as TripRow).driver_id ?? '')] ?? null);
}

export async function deleteDirectTrip(tripId: string): Promise<{ success: boolean }> {
  const db = getDb();
  const { error } = await db
    .from('trips')
    .update({ status: 'cancelled', deleted_at: new Date().toISOString() })
    .eq('id', tripId);
  if (error) {throw error;}
  return { success: true };
}

// ── Booking operations ────────────────────────────────────────────────────────

export async function createDirectBooking(_input: {
  tripId: string;
  userId: string;
  seatsRequested: number;
  pickup?: string;
  dropoff?: string;
  metadata?: Record<string, unknown>;
  bookingStatus?: string;
}) {
  throw new Error('Booking creation requires the authenticated edge API; direct database writes are disabled.');
}

export async function getDirectUserBookings(userId: string) {
  const context = await buildUserContext(userId);
  const db = getDb();
  const { data, error } = await db
    .from('bookings')
    .select('*')
    .eq('passenger_id', context.user.id)
    .order('created_at', { ascending: false });
  if (error) {throw error;}
  return Array.isArray(data) ? (data as RawBooking[]).map(mapBookingRow) : [];
}

export async function getDirectTripBookings(tripId: string) {
  const db = getDb();
  const { data, error } = await db
    .from('bookings')
    .select('*')
    .eq('trip_id', tripId)
    .order('created_at', { ascending: false });
  if (error) {throw error;}
  return Array.isArray(data) ? (data as RawBooking[]).map(mapBookingRow) : [];
}

export async function updateDirectBookingStatus(
  _bookingId: string,
  _status: 'accepted' | 'rejected' | 'cancelled',
) {
  throw new Error('Booking status changes require the authenticated edge API; direct database writes are disabled.');
}

export async function getDirectDriverBookings(userId: string) {
  const context = await buildUserContext(userId);
  const driver = await ensureDriverForUser(context);
  const db = getDb();

  const { data: trips, error: tripsError } = await db
    .from('trips')
    .select('id, origin, destination, departure_date, departure_time')
    .eq('driver_id', getDriverId(driver));
  if (tripsError) {throw tripsError;}

  const tripRows = Array.isArray(trips) ? (trips as TripRow[]) : [];
  const tripMap = new Map(tripRows.map(t => [String(t.id ?? ''), t]));
  const tripIds = tripRows.map(t => String(t.id ?? '')).filter(Boolean);
  if (tripIds.length === 0) {return [];}

  const { data: bookings, error } = await db
    .from('bookings')
    .select('*')
    .in('trip_id', tripIds)
    .order('created_at', { ascending: false });
  if (error) {throw error;}

  return Array.isArray(bookings)
    ? (bookings as RawBooking[]).map(booking => {
        const trip = tripMap.get(String(booking.trip_id ?? ''));
        return mapBookingRow({
          ...booking,
          pickup_location: booking.pickup_location ?? trip?.origin ?? trip?.from_location ?? null,
          dropoff_location: booking.dropoff_location ?? trip?.destination ?? trip?.to_location ?? null,
        });
      })
    : [];
}
