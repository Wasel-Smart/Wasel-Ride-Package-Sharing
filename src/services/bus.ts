import type { SupabaseClient } from '@supabase/supabase-js';
import { bookingsAPI } from './bookings';
import { supabase } from '../utils/supabase/client';
import { BackendRequestError, requestEdgeJson } from './backendWorkflow';
import { trackGrowthEvent } from './growthEngine';
import { tripsAPI } from './trips';
import { OFFICIAL_JORDAN_BUS_ROUTES } from '../data/jordanBusNetwork';
import { isLocalOnlySession } from '../utils/localSession';

export interface BusRoute {
  id: string;
  from: string;
  to: string;
  dep: string;
  arr: string;
  price: number;
  seats: number;
  company: string;
  amenities: string[];
  color: string;
  via: string[];
  duration: string;
  frequency: string;
  punctuality: string;
  pickupPoint: string;
  dropoffPoint: string;
  summary: string;
  departureTimes?: string[];
  scheduleDays?: string;
  serviceLevel?: string;
  sourceUrl?: string;
  lastVerifiedAt?: string;
  dataSource?: 'live' | 'official';
}

export interface BusRouteQuery {
  date?: string;
  seats?: number;
  from?: string;
  to?: string;
}

export interface BusBookingPayload {
  tripId: string;
  seatsRequested: number;
  pickupStop: string;
  dropoffStop: string;
  scheduleDate: string;
  departureTime: string;
  seatPreference: string;
  scheduleMode: 'depart-now' | 'schedule-later';
  totalPrice: number;
}

export interface BusBookingResult {
  source: 'server' | 'local';
  bookingId: string;
  ticketCode: string;
}

export interface StoredBusBooking extends BusBookingPayload {
  id: string;
  created_at: string;
  ticket_code: string;
  status: 'confirmed' | 'cancelled' | 'completed';
  source?: 'server' | 'local';
  backend_booking_id?: string;
}

function toText(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function toNumber(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function toStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter(item => typeof item === 'string' && item.trim().length > 0);
  }
  if (typeof value === 'string' && value.trim()) {
    return value
      .split(/[|,;/]+/)
      .map(item => item.trim())
      .filter(Boolean);
  }
  return [];
}

export function looksLikeBusTrip(item: Record<string, unknown>): boolean {
  const busTokens = ['bus', 'coach', 'intercity', 'shuttle'];
  const candidates = [
    item.type,
    item.mode,
    item.service,
    item.transport_type,
    item.route_type,
    item.company,
    item.title,
    item.summary,
  ].map(x => String(x ?? '').toLowerCase());

  return candidates.some(value => busTokens.some(token => value.includes(token)));
}

export function normalizeBusRoute(raw: Record<string, unknown>, index: number): BusRoute {
  const colors = ['#00E5FF', '#2060E8', '#72C70D', '#FF8A0B'];
  const defaultId = `live-bus-${index + 1}`;
  const from = toText(raw.from ?? raw.origin_city, 'Amman');
  const to = toText(raw.to ?? raw.destination_city, 'Aqaba');
  const dep = toText(raw.departure_time ?? raw.dep, '07:00');
  const arr = toText(raw.arrival_time ?? raw.arr, '11:30');
  const price = toNumber(raw.price_per_seat ?? raw.price, 5);
  const seats = Math.max(
    0,
    Math.floor(toNumber(raw.seats_available ?? raw.available_seats ?? raw.seats, 8)),
  );
  const via = toStringList(raw.via_stops ?? raw.intermediate_stops ?? raw.via);
  const amenities = toStringList(raw.amenities ?? raw.features);

  return {
    id: toText(raw.id, defaultId),
    from,
    to,
    dep,
    arr,
    price,
    seats,
    company: toText(raw.company, 'Wasel Express'),
    amenities: amenities.length ? amenities : ['AC', 'USB'],
    color: colors[index % colors.length] ?? colors[0] ?? '#00E5FF',
    via: via.length ? via : ['Main Corridor'],
    duration: toText(raw.duration, '2h 00m'),
    frequency: toText(raw.frequency, 'Daily'),
    punctuality: toText(raw.punctuality, 'On-time service'),
    pickupPoint: toText(raw.pickup_stop ?? raw.pickupPoint, `${from} Main Terminal`),
    dropoffPoint: toText(raw.dropoff_stop ?? raw.dropoffPoint, `${to} Main Terminal`),
    departureTimes: [dep],
    scheduleDays: toText(raw.schedule_days ?? raw.scheduleDays, 'Selected date'),
    serviceLevel: toText(raw.service_level ?? raw.serviceLevel, 'Standard'),
    summary: toText(
      raw.summary,
      `Scheduled ${from} to ${to} coach with digital boarding details and clear seat availability.`,
    ),
    dataSource: 'live',
  };
}

function matchOfficialRoute(route: BusRoute, query: BusRouteQuery): boolean {
  if (query.from && route.from !== query.from) {return false;}
  if (query.to && route.to !== query.to) {return false;}
  if (query.seats && route.seats < query.seats) {return false;}
  return true;
}

export function getOfficialBusRoutes(query: BusRouteQuery = {}): BusRoute[] {
  const exact = OFFICIAL_JORDAN_BUS_ROUTES.filter(route => matchOfficialRoute(route, query));
  if (exact.length > 0) {return exact;}

  if (query.from || query.to) {
    const close = OFFICIAL_JORDAN_BUS_ROUTES.filter(route => {
      if (query.seats && route.seats < query.seats) {return false;}
      return (
        route.from === query.from ||
        route.to === query.to ||
        route.to === query.from ||
        route.from === query.to
      );
    });
    if (close.length > 0) {return close;}
  }

  return OFFICIAL_JORDAN_BUS_ROUTES.filter(route => !query.seats || route.seats >= query.seats);
}

// Short-lived route cache so repeated bus searches within a session do not each
// hit the trips API. The official route list is a static module const, but the
// live search is a network call; a 60s TTL keeps results fresh for a booking flow
// without hammering the backend on every keystroke or tab switch.
const ROUTE_CACHE_TTL_MS = 60_000;
const ROUTE_CACHE_MAX = 64;
const routeCache = new Map<string, { at: number; routes: BusRoute[] }>();

function routeCacheKey(query: BusRouteQuery): string {
  return `${query.from ?? ''}|${query.to ?? ''}|${query.date ?? ''}|${query.seats ?? ''}`;
}

function cacheRoutes(key: string, routes: BusRoute[]): void {
  routeCache.set(key, { at: Date.now(), routes });
  if (routeCache.size > ROUTE_CACHE_MAX) {
    const oldestKey = [...routeCache.entries()].sort((a, b) => a[1].at - b[1].at)[0]?.[0];
    if (oldestKey) {routeCache.delete(oldestKey);}
  }
}

/**
 * fetchBusRoutesFromDB — queries the bus_routes table in Supabase.
 * Falls back to the static array when the table is unavailable or empty.
 */
async function fetchBusRoutesFromDB(query: BusRouteQuery): Promise<BusRoute[] | null> {
  if (!supabase) { return null; }
  try {
    // `bus_routes` is an optional table that is not part of the generated `Database` types (no
    // migration creates it), so query it through an untyped client and describe rows locally.
    // A missing table simply yields an error here, and the caller falls back to the static routes.
    const untyped = supabase as unknown as SupabaseClient;
    let q = untyped
      .from('bus_routes')
      .select('*')
      .eq('is_active', true);
    if (query.from) { q = q.ilike('from_city', query.from); }
    if (query.to)   { q = q.ilike('to_city',   query.to); }
    if (query.seats) { q = q.gte('seats_available', query.seats); }
    const { data, error } = await q.order('from_city').limit(50);
    if (error || !data || data.length === 0) { return null; }
    return (data as Array<Record<string, unknown>>).map((row, index) => ({
      id: String(row.route_id ?? `db-bus-${index}`),
      from: String(row.from_city ?? ''),
      to: String(row.to_city ?? ''),
      dep: String(row.departure_time ?? '07:00'),
      arr: String(row.arrival_time ?? ''),
      price: Number(row.price_jod ?? 0),
      seats: Number(row.seats_available ?? 0),
      company: String(row.company ?? 'JETT'),
      amenities: Array.isArray(row.amenities) ? row.amenities as string[] : [],
      color: String(row.color ?? '#00E5FF'),
      via: Array.isArray(row.via_stops) ? row.via_stops as string[] : [],
      duration: String(row.duration ?? ''),
      frequency: String(row.frequency ?? ''),
      punctuality: String(row.punctuality ?? ''),
      pickupPoint: String(row.pickup_point ?? ''),
      dropoffPoint: String(row.dropoff_point ?? ''),
      departureTimes: Array.isArray(row.departure_times) ? row.departure_times as string[] : [String(row.departure_time ?? '')],
      scheduleDays: String(row.schedule_days ?? 'Daily'),
      serviceLevel: String(row.service_level ?? 'Standard'),
      summary: String(row.summary ?? ''),
      dataSource: (row.data_source === 'live' ? 'live' : 'official') as 'live' | 'official',
      sourceUrl: row.source_url ? String(row.source_url) : undefined,
      lastVerifiedAt: row.last_verified_at ? String(row.last_verified_at) : undefined,
    }));
  } catch {
    return null;
  }
}
export async function fetchBusRoutes(query: BusRouteQuery): Promise<BusRoute[]> {
  const key = routeCacheKey(query);
  const cached = routeCache.get(key);
  if (cached && Date.now() - cached.at < ROUTE_CACHE_TTL_MS) {
    return cached.routes;
  }

  const officialRoutes = getOfficialBusRoutes(query);

  // 1. Try Supabase bus_routes table (live DB, seat counts accurate)
  const dbRoutes = await fetchBusRoutesFromDB(query);
  if (dbRoutes && dbRoutes.length > 0) {
    cacheRoutes(key, dbRoutes);
    return dbRoutes;
  }

  // 2. Try trips API for operator-posted bus trips
  try {
    const response = await tripsAPI.searchTrips(query.from, query.to, query.date, query.seats);
    const list = Array.isArray(response) ? response : [];

    const busOnly = list
      .filter((item: unknown) => item && typeof item === 'object')
      .map(item => item as unknown as Record<string, unknown>)
      .filter(looksLikeBusTrip)
      .map((item, index) => normalizeBusRoute(item, index));

    if (busOnly.length > 0) {
      cacheRoutes(key, busOnly);
      return busOnly;
    }
  } catch {
    // fall through to static
  }

  // 3. Static fallback (always available offline)
  cacheRoutes(key, officialRoutes);
  return officialRoutes;
}

function persistBusBooking(booking: StoredBusBooking): StoredBusBooking {
  const key = 'wasel-bus-bookings';

  if (typeof window !== 'undefined') {
    let current: StoredBusBooking[] = [];
    try {
      const currentRaw = window.localStorage.getItem(key);
      const parsed = currentRaw ? JSON.parse(currentRaw) : [];
      current = Array.isArray(parsed) ? (parsed as StoredBusBooking[]) : [];
    } catch {
      // keep current as empty array
    }
    const next = [booking, ...current.filter(item => item.id !== booking.id)].slice(0, 50);
    window.localStorage.setItem(key, JSON.stringify(next));
  }

  return booking;
}

function buildBusTicketCode(bookingId: string): string {
  return `BUS-${bookingId
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(-6)
    .toUpperCase()}`;
}

function shouldUseLocalBusFallback(error: unknown): boolean {
  if (error instanceof BackendRequestError) {
    return error.recoverable || error.status === 404;
  }

  const message = error instanceof Error ? error.message : String(error ?? '');
  return (
    message.includes('temporarily unavailable') ||
    message.includes('backend transport is not configured') ||
    message.includes('secure backend') ||
    message.includes('Supabase client is not initialised')
  );
}

function createLocalBusBooking(payload: BusBookingPayload): BusBookingResult {
  const bookingId = `local-bus-${Date.now()}`;
  const ticketCode = buildBusTicketCode(bookingId);

  persistBusBooking({
    ...payload,
    id: bookingId,
    created_at: new Date().toISOString(),
    ticket_code: ticketCode,
    status: 'confirmed',
    source: 'local',
  });

  void trackGrowthEvent({
    eventName: 'bus_booking_created',
    funnelStage: 'booked',
    serviceType: 'bus',
    from: payload.pickupStop,
    to: payload.dropoffStop,
    valueJod: payload.totalPrice,
    metadata: {
      tripId: payload.tripId,
      source: 'local',
      scheduleDate: payload.scheduleDate,
    },
  });

  return {
    source: 'local',
    bookingId,
    ticketCode,
  };
}

export function getStoredBusBookings(): StoredBusBooking[] {
  if (typeof window === 'undefined') {return [];}
  try {
    const raw = window.localStorage.getItem('wasel-bus-bookings');
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function createBusBooking(payload: BusBookingPayload): Promise<BusBookingResult> {
  // Validate up front: never send an invalid request, and never mask a
  // validation failure behind a fabricated confirmation.
  const tripId = payload.tripId?.trim();
  const seats = payload.seatsRequested;
  if (!tripId) {
    throw new Error('A trip is required to book a bus seat.');
  }
  if (!Number.isInteger(seats) || seats < 1 || seats > 8) {
    throw new Error('Choose between 1 and 8 seats.');
  }

  try {
    const server = await bookingsAPI.createBooking({
      tripId,
      seatsRequested: seats,
      pickup: payload.pickupStop,
      dropoff: payload.dropoffStop,
      metadata: {
        service_type: 'bus',
        schedule_date: payload.scheduleDate,
        departure_time: payload.departureTime,
        seat_preference: payload.seatPreference,
        schedule_mode: payload.scheduleMode,
        total_price: payload.totalPrice,
      },
    });

    const bookingId =
      server.booking_id || (typeof server.id === 'string' ? server.id : `server-${Date.now()}`);

    const result: BusBookingResult = {
      source: 'server',
      bookingId: String(bookingId),
      ticketCode: buildBusTicketCode(String(bookingId)),
    };

    persistBusBooking({
      ...payload,
      id: String(bookingId),
      backend_booking_id: String(bookingId),
      created_at: new Date().toISOString(),
      ticket_code: result.ticketCode,
      status: 'confirmed',
      source: 'server',
    });

    void trackGrowthEvent({
      eventName: 'bus_booking_created',
      funnelStage: 'booked',
      serviceType: 'bus',
      from: payload.pickupStop,
      to: payload.dropoffStop,
      valueJod: payload.totalPrice,
      metadata: {
        tripId: payload.tripId,
        source: 'server',
        scheduleDate: payload.scheduleDate,
      },
    });
    return result;
  } catch (error) {
    // Only seeded demo / Playwright E2E sessions carry no real backend token, so a
    // local booking record is the only way that flow can exercise the UI. Real
    // signed-in users are never affected and never receive a fake confirmation.
    if (isLocalOnlySession() && shouldUseLocalBusFallback(error)) {
      return createLocalBusBooking(payload);
    }

    // Fail closed: a real user whose seat could not be reserved must see the
    // failure, never a fabricated "confirmed" ticket. Only the server can hold
    // a seat, so a server failure means no seat exists.
    //
    // A deliberate 4xx rejection from the server (e.g. "not enough seats") already carries a
    // rider-readable reason, so it is shown as-is. Anything else (transport errors, 5xx, raw
    // internal messages) is replaced with a clear, non-technical message.
    const isDeliberateRejection =
      error instanceof BackendRequestError &&
      typeof error.status === 'number' &&
      error.status >= 400 &&
      error.status < 500 &&
      error.status !== 401 &&
      error.message.trim().length > 0;

    if (isDeliberateRejection) {
      throw error;
    }

    throw new Error(
      'Your bus seat could not be confirmed. No charge was made — please try again.',
      { cause: error },
    );
  }
}

// ── Bus booking cancellation ───────────────────────────────────────────────────

export interface BusCancellationResult {
  refundJOD: number;
  policyLabel: string;
}

/**
 * Cancels a bus booking. Attempts the backend first; falls back to a local
 * status update. Returns refund information from the server when available.
 */
export async function cancelBusBooking(
  bookingId: string,
  reason = 'User cancelled',
): Promise<BusCancellationResult> {
  const stored = getStoredBusBookings().find(
    item => item.id === bookingId || item.backend_booking_id === bookingId,
  );
  const markCancelledLocally = () => {
    if (stored) {
      persistBusBooking({ ...stored, status: 'cancelled' });
    }
  };

  // Seeded demo / E2E sessions carry no backend token, so there is nothing to cancel server-side.
  if (isLocalOnlySession() || stored?.source === 'local') {
    markCancelledLocally();
    return { refundJOD: 0, policyLabel: 'Demo booking cancelled locally; no payment was taken' };
  }

  // Fail closed (same stance as createBusBooking): a real booking only counts as cancelled once
  // the server confirms it. A swallowed failure would leave the seat held and the payment live
  // while the user believes it is cancelled.
  const trimmedReason = reason.trim();
  const response = await requestEdgeJson<{ ok?: boolean; refundRequired?: boolean }>({
    path: '/cancellations/bookings',
    operation: 'Bus booking cancellation',
    authMode: 'required',
    method: 'POST',
    body: {
      bookingId: stored?.backend_booking_id ?? bookingId,
      reason: trimmedReason.length >= 2 ? trimmedReason.slice(0, 500) : 'User cancelled',
    },
  });

  markCancelledLocally();
  const refundRequired = Boolean(response?.refundRequired);
  return {
    refundJOD: refundRequired ? Number(stored?.totalPrice ?? 0) : 0,
    policyLabel: refundRequired
      ? 'Refund will be returned to your original payment method'
      : 'Cancelled. No refund is due for this booking.',
  };
}

// ── Ticket barcode data URL ────────────────────────────────────────────────────

/**
 * Returns a data URL for a simple Code-128-style ticket barcode rendered on a
 * canvas element. No external library required -- uses a subset of Code 128B
 * enough to encode alphanumeric ticket codes like "BUS-20241130-AMMAN-MAN-A1B2C3D4".
 *
 * Returns null in SSR environments where `document` is unavailable.
 */
export function generateTicketBarcodeDataUrl(ticketCode: string): string | null {
  if (typeof document === 'undefined') { return null; }
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 80;
  const ctx = canvas.getContext('2d');
  if (!ctx) { return null; }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 320, 80);
  ctx.fillStyle = '#000000';
  // Render simplified barcode bars based on char codes (visual only, not scannable)
  const chars = ticketCode.replace(/[^A-Z0-9-]/g, '');
  const barWidth = Math.floor(300 / (chars.length * 4 + 2));
  let x = 10;
  for (let i = 0; i < chars.length; i++) {
    const v = chars.charCodeAt(i);
    for (let b = 0; b < 4; b++) {
      if ((v >> b) & 1) {
        ctx.fillRect(x, 8, barWidth, 56);
      }
      x += barWidth + 1;
    }
  }
  // Ticket code text below bars
  ctx.font = '11px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(ticketCode, 160, 75);
  return canvas.toDataURL('image/png');
}