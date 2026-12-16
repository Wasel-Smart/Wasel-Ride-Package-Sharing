import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';
import { z } from 'https://esm.sh/zod@3.23.8';
import { log } from './_shared/logger.ts';
import {
  decideBookingTransition,
  decidePassengerSettlement,
  isCashBooking,
  isStaffRole,
  parseEntityRoute,
} from './policy.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const APP_BASE_URL = (Deno.env.get('APP_BASE_URL') ?? 'https://wasel14.online').replace(/\/$/, '');
const ADDITIONAL_ALLOWED_ORIGINS = Deno.env.get('ALLOWED_ORIGINS') ?? '';
const ALLOW_LOCAL_ORIGINS = Deno.env.get('ALLOW_LOCAL_ORIGINS') === 'true';

const responseBaseHeaders = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-csrf-token',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

function resolveAllowedOrigin(origin: string | null): string | null {
  if (!origin) {return null;}
  try {
    const url = new URL(origin);
    if (url.origin === new URL(APP_BASE_URL).origin) {return url.origin;}
    if (ALLOW_LOCAL_ORIGINS && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) {return url.origin;}
    const extra = ADDITIONAL_ALLOWED_ORIGINS.split(',').map(s => s.trim()).filter(Boolean);
    if (extra.includes(url.origin)) {return url.origin;}
  } catch { /* ignore */ }
  return null;
}

function buildResponseHeaders(request: Request): Headers {
  const headers = new Headers();
  const allowedOrigin = resolveAllowedOrigin(request.headers.get('origin'));
  Object.entries(responseBaseHeaders).forEach(([k, v]) => headers.set(k, v));
  headers.set('Vary', 'Origin');
  if (allowedOrigin) {headers.set('Access-Control-Allow-Origin', allowedOrigin);}
  return headers;
}

function getAdminClient() {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {throw new Error('Supabase not configured');}
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function authenticateRequest(request: Request) {
  const authorization = request.headers.get('Authorization') ?? '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!token) {return { error: json({ error: 'Missing bearer token' }, 401) };}
  const admin = getAdminClient();
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) {return { error: json({ error: 'Invalid auth token' }, 401) };}
  const { data: byAuthUser, error: byAuthError } = await admin.from('users').select('*').eq('auth_user_id', authData.user.id).maybeSingle();
  if (byAuthError) {return { error: json({ error: 'Internal server error' }, 500) };}
  let canonicalUser = byAuthUser;
  if (!canonicalUser) {
    const fallback = await admin.from('users').select('*').eq('id', authData.user.id).maybeSingle();
    canonicalUser = fallback.data;
    if (fallback.error || !canonicalUser) {return { error: json({ error: 'User not found' }, 404) };}
  }
  return { admin, authUser: authData.user, canonicalUser };
}

type AuthContext = Exclude<Awaited<ReturnType<typeof authenticateRequest>>, { error: Response }>;

function toNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

// ---------------------------------------------------------------------------
// Zod schemas: every mutating body is validated before it touches money.
// ---------------------------------------------------------------------------
const createBookingSchema = z.object({
  trip_id: z.string().uuid(),
  seats_requested: z.coerce.number().int().min(1).max(8).default(1),
  pickup_stop: z.string().max(200).optional(),
  pickup_location: z.string().max(200).optional(),
  dropoff_stop: z.string().max(200).optional(),
  dropoff_location: z.string().max(200).optional(),
  payment_method: z.enum(['wallet_balance', 'cash', 'card_payment', 'local_gateway']).default('wallet_balance'),
}).strip();

// 'refunded' is intentionally not accepted: refunds only happen through cancellation.
const updateBookingSchema = z.object({
  status: z.enum(['accepted', 'rejected', 'confirmed', 'checked_in', 'cancelled', 'completed']),
}).strip();

// A client-supplied payment_reference or debit_wallet flag is never trusted, so
// the schema only accepts the method; the server decides how money moves.
const settlePaymentSchema = z.object({
  payment_method: z.enum(['wallet_balance', 'card_payment', 'local_gateway', 'government_api']),
}).strip();

// User-facing messages for known RPC failures; anything else is generic 500
// so internal error text never reaches the client.
const knownRpcErrors: Array<{ match: string; status: number; message: string }> = [
  { match: 'not enough seats', status: 409, message: 'Not enough seats available on this trip.' },
  { match: 'trip is not available', status: 409, message: 'This trip is no longer available for booking.' },
  { match: 'active booking already exists', status: 409, message: 'You already have a booking on this trip.' },
  { match: 'trip not found', status: 404, message: 'Trip not found.' },
  { match: 'insufficient wallet balance', status: 402, message: 'Insufficient wallet balance.' },
  { match: 'wallet not found', status: 404, message: 'Wallet not found.' },
  { match: 'passenger wallet not found', status: 404, message: 'Wallet not found.' },
  { match: 'booking not found', status: 404, message: 'Booking not found.' },
  { match: 'booking can no longer be paid', status: 409, message: 'This booking can no longer be paid or refunded.' },
  { match: 'a provider payment reference', status: 403, message: 'This payment must be confirmed by the payment provider.' },
  { match: 'unsupported payment method', status: 400, message: 'Unsupported payment method.' },
  { match: 'booking is not a cash booking', status: 409, message: 'This booking is not a cash booking.' },
  { match: 'not ready to complete', status: 409, message: 'This booking is not ready to be completed.' },
  { match: 'only the trip driver', status: 403, message: 'Only the trip driver may complete this booking.' },
];

function rpcErrorText(error: unknown): string {
  return typeof error === 'object' && error !== null && 'message' in error
    ? String((error as { message?: unknown }).message ?? '')
    : String(error);
}

function safeRpcError(raw: string): { status: number; message: string } {
  const lower = raw.toLowerCase();
  for (const known of knownRpcErrors) {
    if (lower.includes(known.match)) {return { status: known.status, message: known.message };}
  }
  return { status: 500, message: 'Booking request could not be completed. Please try again.' };
}

function rpcFailure(error: unknown): Response {
  const raw = rpcErrorText(error);
  const mapped = safeRpcError(raw);
  if (mapped.status >= 500) { log.error('booking.rpc.failed', { error: raw }); }
  return json({ error: mapped.message }, mapped.status);
}

function zodErrorToResponse(result: { success: boolean; error?: z.ZodError }) {
  const first = result.error?.issues?.[0];
  const field = first?.path?.join('.') ?? 'body';
  return json({ error: `Invalid request: ${field} is ${first?.message ?? 'invalid'}.` }, 400);
}

function mapBookingRow(row: Record<string, unknown>) {
  const amount = toNumber(row.amount ?? row.total_price, 0);
  return {
    ...row,
    id: String(row.booking_id ?? row.id ?? ''),
    booking_id: String(row.booking_id ?? row.id ?? ''),
    seats_requested: toNumber(row.seats_requested ?? row.seats_booked, 1),
    seats_booked: toNumber(row.seats_booked ?? row.seats_requested, 1),
    price_per_seat: toNumber(row.price_per_seat, amount),
    total_price: amount,
    amount,
    status: String(row.booking_status ?? row.status ?? 'pending'),
    booking_status: String(row.booking_status ?? row.status ?? 'pending'),
    payment_status: String(row.payment_status ?? 'unpaid'),
  };
}

/** trips.driver_id is a drivers.driver_id, so resolve the caller's driver record first. */
async function isTripDriver(auth: AuthContext, tripId: string | null | undefined): Promise<boolean> {
  if (!tripId) {return false;}
  const { data: driver } = await auth.admin
    .from('drivers')
    .select('driver_id')
    .eq('user_id', auth.canonicalUser.id)
    .maybeSingle();
  if (!driver?.driver_id) {return false;}
  const { data: trip } = await auth.admin
    .from('trips')
    .select('driver_id')
    .eq('trip_id', tripId)
    .maybeSingle();
  return Boolean(trip?.driver_id) && String(trip!.driver_id) === String(driver.driver_id);
}

async function handleBookingCollectionForTrip(auth: AuthContext, tripId: string) {
  // Only the trip's own driver (or staff) may list the passengers booked on a trip.
  const allowed = isStaffRole(auth.canonicalUser.role) || await isTripDriver(auth, tripId);
  if (!allowed) {return json({ error: 'Only the trip driver may view these bookings.' }, 403);}
  const { data, error } = await auth.admin.from('bookings').select('*').eq('trip_id', tripId).order('created_at', { ascending: false });
  if (error) {return json({ error: 'Internal server error' }, 500);}
  return json((Array.isArray(data) ? data : []).map(mapBookingRow));
}

async function handleBookingRequest(request: Request, path: string) {
  const auth = await authenticateRequest(request);
  if ('error' in auth) {return auth.error;}

  if (request.method === 'POST' && path === '/bookings') {
    const rawBody = await request.json().catch(() => ({}));
    const parsed = createBookingSchema.safeParse(rawBody);
    if (!parsed.success) {
      log.warn('booking.create.validation', { issues: parsed.error?.issues?.map((i: z.ZodIssue) => i.message) });
      return zodErrorToResponse(parsed as { success: boolean; error: z.ZodError });
    }
    const body = parsed.data;
    log.info('booking.create', { tripId: body.trip_id, seats: body.seats_requested, method: body.payment_method });
    const tripId = body.trip_id;
    const seatsRequested = body.seats_requested;
    const paymentMethod = body.payment_method;

    // Money must move before a non-cash booking is confirmed: those park at
    // pending_payment until settle-payment (wallet) or a verified provider
    // webhook (card / gateway) runs. Cash is confirmed immediately and is
    // collected by the driver, then completed through app_complete_cash_booking.
    const status = paymentMethod === 'cash' ? 'confirmed' : 'pending_payment';

    // Server-authoritative surge: price the seats at the live demand/supply
    // ratio around the trip origin, not whatever the client sent. Any failure
    // degrades to 1.0x so pricing never blocks a booking.
    let surge = 1.0;
    let surgeDemand: { pending_trips: number; available_drivers: number } | null = null;
    const { data: trip } = await auth.admin
      .from('trips')
      .select('price_per_seat, origin_lat, origin_lng')
      .eq('trip_id', tripId)
      .maybeSingle();
    if (trip && typeof trip.origin_lat === 'number' && typeof trip.origin_lng === 'number') {
      const { data: rawSurgeRow } = await auth.admin
        .rpc('get_surge_data', { p_latitude: trip.origin_lat, p_longitude: trip.origin_lng })
        .maybeSingle();
      const surgeRow = rawSurgeRow as { recommended_surge?: number; pending_trips?: number; available_drivers?: number } | null;
      if (surgeRow && typeof surgeRow.recommended_surge === 'number' && surgeRow.recommended_surge >= 1) {
        surge = Math.min(surgeRow.recommended_surge, 2);
        surgeDemand = { pending_trips: surgeRow.pending_trips ?? 0, available_drivers: surgeRow.available_drivers ?? 0 };
      }
    }
    // p_total_price is the PER-SEAT unit price: the RPC multiplies it by the seat count.
    const unitPrice = Math.round((Number(trip?.price_per_seat ?? 0) || 0) * surge * 100) / 100;
    const totalPrice = Math.round(unitPrice * seatsRequested * 100) / 100;

    const { data, error } = await auth.admin.rpc('app_create_ride_booking', {
      p_trip_id: tripId,
      p_passenger_id: auth.canonicalUser.id,
      p_seats_requested: seatsRequested,
      p_pickup: body.pickup_stop ?? body.pickup_location ?? null,
      p_dropoff: body.dropoff_stop ?? body.dropoff_location ?? null,
      p_booking_status: status,
      p_total_price: unitPrice,
    });
    if (error) {return rpcFailure(error);}

    const createdId = data && typeof data === 'object' && 'booking_id' in data
      ? String((data as { booking_id: string }).booking_id)
      : '';

    // Persist the payment method and surge in one follow-up write. If it fails the
    // booking would be ambiguous (a cash booking could never complete), so the
    // reservation is rolled back through the refund RPC, which restores the seats.
    if (createdId) {
      const metadata: Record<string, unknown> = { payment_method: paymentMethod };
      if (surge !== 1.0) {metadata.surge_multiplier = surge;}
      const { error: metaError } = await auth.admin.from('bookings').update(metadata).eq('booking_id', createdId);
      if (metaError) {
        console.error('Booking metadata write failed, rolling back:', metaError.message);
        await auth.admin.rpc('app_refund_booking_on_cancel', { p_booking_id: createdId });
        return json({ error: 'Booking request could not be completed. Please try again.' }, 500);
      }
    }

    const booking = mapBookingRow({ ...(data as Record<string, unknown>), payment_method: paymentMethod });
    return json({ booking, next_step: paymentMethod === 'cash' ? 'confirmed' : 'settle_payment', surge_multiplier: surge, surge, unit_price: unitPrice, total_price: totalPrice, surge_demand: surgeDemand });
  }

  const bookingRoute = parseEntityRoute(path, 'bookings');
  if (request.method === 'GET' && bookingRoute?.id === 'user') {
    // Always the caller's own bookings, whatever user id the URL carries.
    const { data, error } = await auth.admin.from('bookings').select('*').eq('passenger_id', auth.canonicalUser.id).order('created_at', { ascending: false });
    if (error) {return json({ error: 'Internal server error' }, 500);}
    return json((Array.isArray(data) ? data : []).map(mapBookingRow));
  }

  if (request.method === 'GET' && bookingRoute?.action === 'trip' && bookingRoute?.id) {
    return handleBookingCollectionForTrip(auth, bookingRoute.id);
  }

  // POST /bookings/:id/settle-payment -- passenger wallet payment only.
  if (request.method === 'POST' && bookingRoute?.action === 'settle-payment' && bookingRoute?.id) {
    const rawBody = await request.json().catch(() => ({}));
    const parsed = settlePaymentSchema.safeParse(rawBody);
    if (!parsed.success) {return zodErrorToResponse(parsed as { success: boolean; error: z.ZodError });}
    const body = parsed.data;

    const { data: booking } = await auth.admin
      .from('bookings')
      .select('booking_id, passenger_id, payment_status, booking_status')
      .eq('booking_id', bookingRoute.id)
      .maybeSingle();
    if (!booking) {return json({ error: 'Booking not found.' }, 404);}
    // Only the booking's passenger may pay for it.
    if (String(booking.passenger_id) !== String(auth.canonicalUser.id)) {
      return json({ error: 'Only the passenger may settle this booking.' }, 403);
    }
    if (String(booking.payment_status) === 'paid') {
      return json({ payment_status: 'paid', already_settled: true });
    }

    const decision = decidePassengerSettlement({
      paymentMethod: body.payment_method,
      bookingStatus: String(booking.booking_status ?? ''),
      paymentStatus: String(booking.payment_status ?? ''),
    });
    if (!decision.ok) {return json({ error: decision.error }, decision.status);}

    // The wallet is always debited server-side; no client reference is forwarded.
    const { data: settle, error: settleError } = await auth.admin.rpc('app_settle_booking_payment', {
      p_booking_id: bookingRoute.id,
      p_payment_method: decision.paymentMethod,
      p_payment_reference: null,
      p_debit_wallet: decision.debitWallet,
    });
    if (settleError) {return rpcFailure(settleError);}
    return json(settle);
  }

  if (request.method === 'PUT' && bookingRoute?.id) {
    const rawBody = await request.json().catch(() => ({}));
    const parsed = updateBookingSchema.safeParse(rawBody);
    if (!parsed.success) {return zodErrorToResponse(parsed as { success: boolean; error: z.ZodError });}

    const { data: booking, error: bookingLookupErr } = await auth.admin
      .from('bookings')
      .select('booking_id, trip_id, passenger_id, payment_status, payment_method, booking_status')
      .eq('booking_id', bookingRoute.id)
      .maybeSingle();
    if (bookingLookupErr) {return json({ error: 'Internal server error' }, 500);}
    if (!booking) {return json({ error: 'Booking not found' }, 404);}

    const isPassenger = String(booking.passenger_id) === String(auth.canonicalUser.id);
    const isDriverOrStaff = isStaffRole(auth.canonicalUser.role) || await isTripDriver(auth, booking.trip_id);
    if (!isPassenger && !isDriverOrStaff) {
      return json({ error: 'Only the trip driver may update this booking.' }, 403);
    }

    const transition = decideBookingTransition({
      requestedStatus: parsed.data.status,
      currentStatus: String(booking.booking_status ?? ''),
      paymentStatus: String(booking.payment_status ?? ''),
      paymentMethod: booking.payment_method as string | null,
      // A user who is both passenger and driver of the trip is treated as the driver.
      isPassenger: isPassenger && !isDriverOrStaff,
      isDriverOrStaff,
    });
    if (!transition.ok) {return json({ error: transition.error }, transition.status);}
    const status = transition.next;

    // ── Completion → payout ────────────────────────────────────────────────
    if (status === 'completed') {
      if (isCashBooking(booking)) {
        // Cash: no wallet movement. The platform fee is recorded as a receivable.
        const { data: cash, error: cashError } = await auth.admin.rpc('app_complete_cash_booking', {
          p_booking_id: bookingRoute.id,
          p_actor_user_id: auth.canonicalUser.id,
        });
        if (cashError) {return rpcFailure(cashError);}
        const { data: doneCash } = await auth.admin.from('bookings').select('*').eq('booking_id', bookingRoute.id).maybeSingle();
        return json({ ...mapBookingRow(doneCash ?? {}), ...(cash as Record<string, unknown>) });
      }

      const paymentOk = ['paid', 'settled', 'captured'].includes(String(booking.payment_status ?? '').toLowerCase());
      if (!paymentOk) {
        return json({ error: 'Payment must be settled before this trip can be completed.' }, 409);
      }

      // One RPC: credits the driver's wallet, records the platform fee, and sets
      // booking_status = 'completed' atomically. Terminal bookings were already
      // rejected above, so a completed booking can never pay out twice.
      const { data: payoutTxnId, error: payoutError } = await auth.admin.rpc('app_credit_driver_earnings', {
        p_booking_id: bookingRoute.id,
      });
      if (payoutError) {return rpcFailure(payoutError);}

      const { data: completed, error: reloadError } = await auth.admin.from('bookings').select('*').eq('booking_id', bookingRoute.id).maybeSingle();
      if (reloadError || !completed) {return json({ error: 'Internal server error' }, 500);}
      return json({ ...mapBookingRow(completed), payout_transaction_id: payoutTxnId ?? null });
    }

    // ── Cancellation → refund + seat restore (atomic in the RPC) ───────────
    if (status === 'cancelled') {
      const { error: refundError } = await auth.admin.rpc('app_refund_booking_on_cancel', {
        p_booking_id: bookingRoute.id,
      });
      // A failed refund must never leave a cancelled booking with the money
      // still taken, so every refund error aborts the cancellation.
      if (refundError) {return rpcFailure(refundError);}
      const { data: refunded, error: reloadError } = await auth.admin
        .from('bookings')
        .select('*')
        .eq('booking_id', bookingRoute.id)
        .maybeSingle();
      if (reloadError || !refunded) {return json({ error: 'Internal server error' }, 500);}
      return json(mapBookingRow(refunded));
    }

    // confirmed / checked_in. The current-status predicate stops a concurrent
    // request from replaying a stale transition.
    const { data, error } = await auth.admin.from('bookings').update({
      booking_status: status,
      confirmed_by_driver: status === 'confirmed' ? true : undefined,
    })
      .eq('booking_id', bookingRoute.id)
      .eq('booking_status', String(booking.booking_status))
      .select('*')
      .maybeSingle();
    if (error) {return json({ error: 'Internal server error' }, 500);}
    if (!data) {return json({ error: 'Booking status changed; reload and try again.' }, 409);}
    return json(mapBookingRow(data));
  }

  return undefined;
}

Deno.serve(async (request: Request) => {
  const headers = buildResponseHeaders(request);
  if (request.method === 'OPTIONS') {return new Response(null, { status: 204, headers });}

  try {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^.*booking-service/, '') || '/';
    let response: Response | undefined;

    if (path.startsWith('/bookings')) {
      response = await handleBookingRequest(request, path);
      if (!response) {response = json({ error: 'Not found' }, 404);}
    } else if (path === '/health') {
      response = json({ status: 'ok', service: 'booking-service', timestamp: new Date().toISOString() });
    } else {
      response = json({ error: 'Not found', service: 'booking-service' }, 404);
    }

    const finalHeaders = new Headers(response.headers);
    headers.forEach((value, key) => finalHeaders.set(key, value));
    return new Response(response.body, { status: response.status, headers: finalHeaders });
  } catch (error) {
    // Never echo raw error text to the client; log full detail server-side.
    console.error('Booking service error:', error instanceof Error ? error.message : String(error), error instanceof Error ? (error.stack ?? '') : '');
    return json({ error: 'Internal server error' }, 500);
  }
});
