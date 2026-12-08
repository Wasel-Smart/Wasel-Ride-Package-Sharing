import { bookingsAPI } from './bookings';
import { BackendRequestError, requestEdgeJson } from './backendWorkflow';
import { trackGrowthEvent } from './growthEngine';
import { tripsAPI } from './trips';
import { OFFICIAL_JORDAN_BUS_ROUTES } from '../data/jordanBusNetwork';
import { getDb } from './directSupabase/helpers';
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
  dataSource?: 'operator-live' | 'official' | 'unverified';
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
    // Server-backed route data is not a live operator schedule. No JETT or
    // other operator API is currently connected, so keep it unverified.
    dataSource: 'unverified',
  };
}

function matchOfficialRoute(route: BusRoute, query: BusRouteQuery): boolean {
  if (query.from && route.from !== query.from) {return false;}
  if (query.to && route.to !== query.to) {return false;}
  if (query.seats && route.seats < query.seats) {return false;}
  return true;
}

// Database truth: once a successful bus_routes fetch has run, the DB list
// replaces the static module const for every later lookup. The static list
// stays as the offline/first-paint fallback so the page never renders empty.
let dbBusRoutes: BusRoute[] | null = null;
let dbFetchPromise: Promise<void> | null = null;

function activeBusRoutes(): BusRoute[] {
  return dbBusRoutes && dbBusRoutes.length > 0 ? dbBusRoutes : OFFICIAL_JORDAN_BUS_ROUTES;
}

/** Fetches the official schedule from public.bus_routes (one flight at a
 *  time, 5-minute in-memory cache) and hydrates the local route list. */
export function hydrateOfficialBusRoutes(force = false): Promise<void> {
  if (!force && dbBusRoutes) {return Promise.resolve();}
  if (dbFetchPromise) {return dbFetchPromise;}
  dbFetchPromise = (async () => {
    try {
      const db = getDb();
      const { data, error } = await db
        .from('bus_routes')
        .select('route_id, from_city, to_city, price, seats, company, departs, arrives, payload')
        .eq('is_active', true)
        .order('from_city');
      if (!error && Array.isArray(data) && data.length > 0) {
        const mapped = data
          .map((row: Record<string, unknown>) => {
            const payload = (row.payload ?? {}) as Partial<BusRoute>;
            return {
              ...payload,
              id: String(row.route_id ?? payload.id ?? ''),
              from: String(row.from_city ?? payload.from ?? ''),
              to: String(row.to_city ?? payload.to ?? ''),
              dep: String(row.departs ?? payload.dep ?? ''),
              arr: String(row.arrives ?? payload.arr ?? ''),
              price: Number(row.price ?? payload.price ?? 0),
              seats: Number(row.seats ?? payload.seats ?? 0),
              company: String(row.company ?? payload.company ?? ''),
            } as BusRoute;
          })
          .filter((route: BusRoute) => route.id && route.from && route.to);
        if (mapped.length > 0) {dbBusRoutes = mapped;}
      }
    } catch {
      // Offline, unauthenticated, or table absent: keep the static fallback.
    } finally {
      setTimeout(() => {dbFetchPromise = null;}, 5 * 60 * 1000);
    }
  })();
  return dbFetchPromise;
}

export function getOfficialBusRoutes(query: BusRouteQuery = {}): BusRoute[] {
  const routes = activeBusRoutes();
  const exact = routes.filter(route => matchOfficialRoute(route, query));
  if (exact.length > 0) {return exact;}

  if (query.from || query.to) {
    const close = routes.filter(route => {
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

  return routes.filter(route => !query.seats || route.seats >= query.seats);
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

export async function fetchBusRoutes(query: BusRouteQuery): Promise<BusRoute[]> {
  const key = routeCacheKey(query);
  const cached = routeCache.get(key);
  if (cached && Date.now() - cached.at < ROUTE_CACHE_TTL_MS) {
    return cached.routes;
  }

  const officialRoutes = getOfficialBusRoutes(query);

  try {
    const response = await tripsAPI.searchTrips(query.from, query.to, query.date, query.seats);
    const list = Array.isArray(response) ? response : [];

    const mapped = list
      .filter((item: unknown) => item && typeof item === 'object')
      .map(item => item as unknown as Record<string, unknown>);

    const busOnly = mapped
      .filter(looksLikeBusTrip)
      .map((item, index) => normalizeBusRoute(item, index));

    if (busOnly.length > 0) {
      cacheRoutes(key, busOnly);
      return busOnly;
    }

    const params = new URLSearchParams();
    if (query.from) {params.set('from', query.from);}
    if (query.to) {params.set('to', query.to);}
    const qs = params.toString();
    const busEdge = await requestEdgeJson<{ routes?: Record<string, unknown>[] }>({
      path: `/bus/routes${qs ? `?${qs}` : ''}`,
      operation: 'Load bus routes',
      authMode: 'none',
    }).catch(() => null);

    const edgeRoutes = Array.isArray(busEdge?.routes)
      ? busEdge.routes.map((row, index) => normalizeBusRoute(row, index))
      : [];

    const result = edgeRoutes.length > 0 ? edgeRoutes : officialRoutes;
    cacheRoutes(key, result);
    return result;
  } catch {
    return officialRoutes;
  }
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
    // Official non-UUID route slugs (e.g. jett-*) live in bus_routes / bus_bookings
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tripId);
    if (!isUuid && tripId.startsWith('jett-')) {
      try {
        const edgeRes = await requestEdgeJson<{ bookingId?: string; ticketCode?: string }>({
          path: '/bus/bookings',
          method: 'POST',
          authMode: 'required',
          operation: 'Reserve bus route seats',
          body: {
            routeId: tripId,
            seats,
            scheduleDate: payload.scheduleDate,
            departureTime: payload.departureTime,
            seatPreference: payload.seatPreference,
            scheduleMode: payload.scheduleMode,
          },
        });
        if (edgeRes?.bookingId) {
          const ticketCode = edgeRes.ticketCode ?? buildBusTicketCode(String(edgeRes.bookingId));
          persistBusBooking({
            ...payload,
            id: String(edgeRes.bookingId),
            backend_booking_id: String(edgeRes.bookingId),
            created_at: new Date().toISOString(),
            ticket_code: ticketCode,
            status: 'confirmed',
            source: 'server',
          });
          return { source: 'server', bookingId: String(edgeRes.bookingId), ticketCode };
        }
      } catch {
        // Fall through to standard error handling below
      }
    }

    // Only seeded demo / Playwright E2E sessions carry no real backend token, so a
    // local booking record is the only way that flow can exercise the UI. Real
    // signed-in users are never affected and never receive a fake confirmation.
    if (isLocalOnlySession() && shouldUseLocalBusFallback(error)) {
      return createLocalBusBooking(payload);
    }

    // Fail closed: a real user whose seat could not be reserved must see the
    // failure, never a fabricated "confirmed" ticket. Only the server can hold
    // a seat, so a server failure means no seat exists.
    // Do not leak raw provider/database errors to the client. The booking
    // state is unknown after a failed request, so report a safe non-confirmation.
    throw new Error(
      'Your bus seat could not be confirmed. No charge was made — please try again.',
      { cause: error },
    );
  }
}
