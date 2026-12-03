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

async function getTripCountForDriver(driverId?: string | null): Promise<number> {
  if (!driverId) {return 0;}
  const db = getDb();
  const { count, error } = await db
    .from('trips')
    .select('trip_id', { count: 'exact', head: true })
    .eq('driver_id', driverId);
  if (error) {return 0;}
  return toNumber(count, 0);
}

async function fetchProfilesByDriverIds(driverIds: string[]): Promise<Record<string, RawProfile>> {
  const uniqueIds = Array.from(new Set(driverIds.filter(Boolean)));
  if (uniqueIds.length === 0) {return {};}

  const db = getDb();
  const { data: driverRows, error } = await db
    .from('drivers')
    .select('*')
    .in('driver_id', uniqueIds);
  if (error || !Array.isArray(driverRows) || driverRows.length === 0) {return {};}

  const userIds = driverRows.map((d: DriverRow) => d.user_id).filter(Boolean);
  const { data: users } = await db.from('users').select('*').in('id', userIds);
  const { data: wallets } = await db.from('wallets').select('*').in('user_id', userIds);

  const userMap = new Map<string, UserRow>(
    (Array.isArray(users) ? users : []).map((u: UserRow) => [u.id, u]),
  );
  const walletMap = new Map<string, WalletRow>(
    (Array.isArray(wallets) ? wallets : []).map((w: WalletRow) => [String(w.user_id), w]),
  );

  const resultEntries = await Promise.all(
    (driverRows as DriverRow[]).map(async driver => {
      const user = userMap.get(driver.user_id);
      if (!user) {return null;}
      const verification = await getLatestVerificationRecord(driver.user_id).catch(() => null);
      const tripCount = await getTripCountForDriver(driver.driver_id).catch(() => 0);
      const context: UserContext = {
        user,
        wallet: walletMap.get(driver.user_id) ?? null,
        verification,
        driver,
        authUserId: user.auth_user_id ?? user.id,
      };
      return [driver.driver_id, mapProfileFromContext(context, { tripCount })] as const;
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
  const tripCount = await getTripCountForDriver(context.driver?.driver_id).catch(() => 0);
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
      'trip_id, driver_id, origin_city, destination_city, departure_time, available_seats, price_per_seat, trip_status, allow_packages, package_capacity, vehicle_make, vehicle_model, notes, created_at',
    )
    .is('deleted_at', null);

  if (from) {query = query.ilike('origin_city', `%${from}%`);}
  if (to) {query = query.ilike('destination_city', `%${to}%`);}
  if (date)
    {query = query
      .gte('departure_time', `${date}T00:00:00`)
      .lt('departure_time', `${date}T23:59:59.999`);}
  if (seats) {query = query.gte('available_seats', seats);}
  query = query.in('trip_status', ['open', 'booked', 'in_progress']).order('departure_time');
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
      'trip_id, driver_id, origin_city, destination_city, departure_time, available_seats, price_per_seat, trip_status, allow_packages, package_capacity, vehicle_make, vehicle_model, notes, created_at',
    )
    .eq('trip_id', tripId)
    .maybeSingle();
  if (error) {throw error;}
  if (!data) {return null;}
  const profiles = await fetchProfilesByDriverIds([String((data as TripRow).driver_id ?? '')]);
  return mapTripRow(data as TripRow, profiles[String((data as TripRow).driver_id ?? '')] ?? null);
}

export async function getDirectDriverTrips(userId: string): Promise<TripSearchResult[]> {
  const context = await buildUserContext(userId);
  // Users without a submitted driver record have no driver trips yet.
  if (!context.driver) {return [];}
  const driver = context.driver;
  const db = getDb();
  const { data, error } = await db
    .from('trips')
    .select(
      'trip_id, driver_id, origin_city, destination_city, departure_time, available_seats, price_per_seat, trip_status, allow_packages, package_capacity, vehicle_make, vehicle_model, notes, created_at',
    )
    .eq('driver_id', driver.driver_id)
    .order('departure_time', { ascending: false });
  if (error) {throw error;}
  const rows = (Array.isArray(data) ? data : []) as TripRow[];
  const profile = mapProfileFromContext(context, { tripCount: rows.length });
  return rows.map(row => mapTripRow(row, profile));
}

export async function createDirectTrip(
  userId: string,
  tripData: TripCreatePayload,
): Promise<TripSearchResult> {
  // Direct browser inserts bypass the authoritative verification gate.
  // Require the authenticated Edge API; never fall back to an unverified INSERT.
  void userId;
  void tripData;
  throw new Error('Ride creation requires the trusted backend verification gate. Please retry when the server is available.');
  const context = await buildUserContext(userId);
  const driver = await ensureDriverForUser(context);
  const driverStatus = String(driver.driver_status ?? '').toLowerCase();
  const backgroundStatus = String(driver.background_check_status ?? '').toLowerCase();
  const verificationLevel = String(driver.verification_level ?? context.user.verification_level ?? 'level_0');
  const hasLicense = typeof driver.license_number === 'string' && driver.license_number.trim().length >= 4;
  const approved =
    hasLicense &&
    verificationLevel === 'level_3' &&
    ['approved', 'online', 'offline', 'busy'].includes(driverStatus) &&
    ['approved', 'verified'].includes(backgroundStatus);
  if (!approved) {
    throw new Error('Driver approval is required before publishing rides. Check your document status in Trust Center.');
  }
  const db = getDb();
  const vehicleParts = (tripData.carModel ?? '').trim().split(/\s+/).filter(Boolean);
  const [vehicleMake = null, ...vehicleRest] = vehicleParts;
  const departureTime = new Date(`${tripData.date}T${tripData.time}:00`).toISOString();

  const { data, error } = await db
    .from('trips')
    .insert({
      driver_id: driver.driver_id,
      origin_city: tripData.from,
      destination_city: tripData.to,
      departure_time: departureTime,
      available_seats: tripData.seats,
      price_per_seat: tripData.price,
      trip_status: 'open',
      allow_packages: Boolean(tripData.acceptsPackages),
      package_capacity: normalizePackageCapacity(tripData.packageCapacity),
      package_slots_remaining: normalizePackageCapacity(tripData.packageCapacity),
      vehicle_make: vehicleMake,
      vehicle_model: vehicleRest.length > 0 ? vehicleRest.join(' ') : (tripData.carModel ?? null),
      notes: buildTripNotes(tripData),
    })
    .select(
      'trip_id, driver_id, origin_city, destination_city, departure_time, available_seats, price_per_seat, trip_status, allow_packages, package_capacity, vehicle_make, vehicle_model, notes, created_at',
    )
    .single();
  if (error) {throw error;}
  return mapTripRow(data as TripRow, mapProfileFromContext(context));
}

export async function updateDirectTrip(
  tripId: string,
  updates: TripUpdatePayload,
): Promise<TripSearchResult> {
  // Reopening/publishing is an authorization decision and cannot use a client-side fallback.
  if ( updates.status === 'active' ) {
    void tripId;
    throw new Error('Ride publishing requires the trusted backend verification gate. Please retry when the server is available.');
  }
  const db = getDb();
  const payload: Record<string, unknown> = {};

  if (updates.from) {payload.origin_city = updates.from;}
  if (updates.to) {payload.destination_city = updates.to;}
  if (updates.date || updates.time) {
    const current = await getDirectTripById(tripId);
    const date = updates.date ?? current?.date ?? new Date().toISOString().slice(0, 10);
    const time = updates.time ?? current?.time ?? '08:00';
    payload.departure_time = new Date(`${date}T${time}:00`).toISOString();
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
  if (updates.status) {payload.trip_status = normalizeTripStatus(updates.status);}

  const { data, error } = await db
    .from('trips')
    .update(payload)
    .eq('trip_id', tripId)
    .select(
      'trip_id, driver_id, origin_city, destination_city, departure_time, available_seats, price_per_seat, trip_status, allow_packages, package_capacity, vehicle_make, vehicle_model, notes, created_at',
    )
    .single();
  if (error) {throw error;}

  const profiles = await fetchProfilesByDriverIds([String((data as TripRow).driver_id ?? '')]);
  return mapTripRow(data as TripRow, profiles[String((data as TripRow).driver_id ?? '')] ?? null);
}

export async function deleteDirectTrip(tripId: string): Promise<{ success: boolean }> {
  const db = getDb();
  const { error } = await db
    .from('trips')
    .update({ trip_status: 'cancelled', deleted_at: new Date().toISOString() })
    .eq('trip_id', tripId);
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
    .select('trip_id, origin_city, destination_city, departure_time')
    .eq('driver_id', driver.driver_id);
  if (tripsError) {throw tripsError;}

  const tripRows = Array.isArray(trips) ? (trips as TripRow[]) : [];
  const tripMap = new Map(tripRows.map(t => [String(t.trip_id ?? ''), t]));
  const tripIds = tripRows.map(t => String(t.trip_id ?? '')).filter(Boolean);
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
          pickup_location: booking.pickup_location ?? trip?.origin_city ?? null,
          dropoff_location: booking.dropoff_location ?? trip?.destination_city ?? null,
        });
      })
    : [];
}
