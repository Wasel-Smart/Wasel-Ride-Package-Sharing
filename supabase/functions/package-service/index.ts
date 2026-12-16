import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';
import { z } from 'https://esm.sh/zod@3.23.8';
import { log } from './_shared/logger.ts';
import { calculatePackageCommission, calculatePackageDeliveryFee } from './_shared/package-pricing.ts';
import { checkDbRateLimit } from './_shared/rate-limiter.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const APP_BASE_URL = (Deno.env.get('APP_BASE_URL') ?? 'https://wasel14.online').replace(/\/$/, '');
const ADDITIONAL_ALLOWED_ORIGINS = Deno.env.get('ALLOWED_ORIGINS') ?? '';
const ALLOW_LOCAL_ORIGINS = Deno.env.get('ALLOW_LOCAL_ORIGINS') === 'true';

const responseBaseHeaders = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-csrf-token',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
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

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {return false;}
  let result = 0;
  for (let i = 0; i < a.length; i++) {result |= a.charCodeAt(i) ^ b.charCodeAt(i);}
  return result === 0;
}

function toNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function escapeLike(value: string): string {
  return value.replace(/[%_\\]/g, '\\$&');
}

/**
 * outbox-worker authenticates with `Authorization: Bearer <service role key>`.
 * The key is compared rather than merely decoded so an ordinary user JWT cannot
 * reach the event sink and mutate packages without a user session.
 */
function isServiceRoleRequest(request: Request): boolean {
  const authorization = request.headers.get('authorization') ?? '';
  if (!authorization.startsWith('Bearer ')) {return false;}
  if (!SUPABASE_SERVICE_ROLE_KEY) {return false;}
  return constantTimeEqual(authorization.slice(7), SUPABASE_SERVICE_ROLE_KEY);
}

type AdminClient = ReturnType<typeof getAdminClient>;

async function resolveDriverIdForUser(admin: AdminClient, userId: string): Promise<string | null> {
  const { data } = await admin
    .from('drivers')
    .select('driver_id')
    .eq('user_id', userId)
    .maybeSingle();
  return data?.driver_id ? String(data.driver_id) : null;
}

async function isCarrierForPackage(
  admin: AdminClient,
  carrierId: unknown,
  canonicalUserId: string,
): Promise<{ isCarrier: boolean; driverId: string | null }> {
  const driverId = await resolveDriverIdForUser(admin, canonicalUserId);
  const pkgCarrier = carrierId ? String(carrierId) : '';
  const isCarrier = Boolean(pkgCarrier) && (
    pkgCarrier === canonicalUserId ||
    (Boolean(driverId) && pkgCarrier === driverId)
  );
  return { isCarrier, driverId };
}

type TripCandidate = {
  trip_id: string;
  driver_id: string;
  package_slots_remaining: number;
  origin_city: string;
  destination_city: string;
};

/**
 * Find an open trip that accepts packages and matches the package corridor.
 * Never falls back to an unrelated-route trip.
 */
async function findRouteMatchedTrip(
  admin: AdminClient,
  originName: string,
  destName: string,
  explicitTripId?: string,
): Promise<TripCandidate | null> {
  const baseQuery = () =>
    admin
      .from('trips')
      .select('trip_id, driver_id, package_slots_remaining, origin_city, destination_city')
      .eq('allow_packages', true)
      .eq('trip_status', 'open')
      .gt('package_slots_remaining', 0);

  if (explicitTripId) {
    const { data: explicitTrip } = await baseQuery().eq('trip_id', explicitTripId).maybeSingle();
    if (explicitTrip &&
      String(explicitTrip.origin_city ?? '').trim().toLocaleLowerCase() === originName.trim().toLocaleLowerCase() &&
      String(explicitTrip.destination_city ?? '').trim().toLocaleLowerCase() === destName.trim().toLocaleLowerCase()) {
      return explicitTrip as TripCandidate;
    }
  }

  const cleanOrigin = originName.trim();
  const cleanDest = destName.trim();

  if (cleanOrigin && cleanDest) {
    const { data: exact } = await baseQuery()
      .ilike('origin_city', escapeLike(cleanOrigin))
      .ilike('destination_city', escapeLike(cleanDest))
      .limit(1)
      .maybeSingle();
    if (exact) {return exact as TripCandidate;}
  }

  return null;
}

/**
 * Atomically claim a package slot on a trip using optimistic locking and assign
 * the package. Returns assignment status without throwing on slot contention.
 */
async function claimTripSlotAndAssign(
  admin: AdminClient,
  packageId: string,
  trip: TripCandidate,
  source: 'create' | 'outbox' | 'manual',
): Promise<{ assigned: boolean; tripId?: string; reason?: string }> {
  const { data: pkg, error: packageLookupError } = await admin
    .from('packages')
    .select('origin_city, destination_city, status, trip_id')
    .eq('package_id', packageId)
    .maybeSingle();
  if (packageLookupError) {throw new Error(packageLookupError.message);}
  if (!pkg || pkg.status !== 'posted' || pkg.trip_id) {
    return { assigned: false, reason: 'package_not_assignable' };
  }
  const normalizeCity = (value: unknown) => String(value ?? '').trim().toLocaleLowerCase();
  if (normalizeCity(pkg.origin_city) !== normalizeCity(trip.origin_city) ||
      normalizeCity(pkg.destination_city) !== normalizeCity(trip.destination_city)) {
    return { assigned: false, reason: 'route_mismatch' };
  }

  const remaining = toNumber(trip.package_slots_remaining, 0);
  if (remaining <= 0) {
    return { assigned: false, reason: 'slot_taken' };
  }

  const { data: claimed, error: claimError } = await admin
    .from('trips')
    .update({ package_slots_remaining: remaining - 1 })
    .eq('trip_id', trip.trip_id)
    .eq('package_slots_remaining', remaining)
    .eq('trip_status', 'open')
    .eq('allow_packages', true)
    .gt('package_slots_remaining', 0)
    .select('trip_id, driver_id')
    .maybeSingle();
  if (claimError) {throw new Error(claimError.message);}
  if (!claimed) {
    return { assigned: false, reason: 'slot_taken' };
  }

  const { data: assigned, error: assignError } = await admin
    .from('packages')
    .update({ trip_id: claimed.trip_id, carrier_id: claimed.driver_id, status: 'assigned' })
    .eq('package_id', packageId)
    .eq('status', 'posted')
    .is('trip_id', null)
    .eq('origin_city', pkg.origin_city)
    .eq('destination_city', pkg.destination_city)
    .select('package_id')
    .maybeSingle();
  if (assignError || !assigned) {
    // Restore the slot if updating the package failed so capacity does not leak.
    await admin
      .from('trips')
      .update({ package_slots_remaining: remaining })
      .eq('trip_id', claimed.trip_id)
      .eq('package_slots_remaining', remaining - 1);
    if (assignError) {throw new Error(assignError.message);}
    return { assigned: false, reason: 'package_not_assignable' };
  }

  await admin.from('package_events').insert({
    package_id: packageId,
    event_type: 'assignment',
    event_status: 'assigned',
    notes: JSON.stringify({ trip_id: claimed.trip_id, driver_id: claimed.driver_id, source }),
  });

  return { assigned: true, tripId: String(claimed.trip_id) };
}

/**
 * `POST /events` — the fan-out target for `packages.created` and
 * `packages.location-updated`.
 */
async function assignPackageToOpenTrip(admin: AdminClient, packageId: string): Promise<Record<string, unknown>> {
  const { data: existing, error: lookupError } = await admin
    .from('packages')
    .select('trip_id, carrier_id, status, origin_name, destination_name')
    .eq('package_id', packageId)
    .maybeSingle();
  if (lookupError) {throw new Error(lookupError.message);}
  if (!existing) {return { assigned: false, reason: 'not_found' };}

  if (existing.trip_id || existing.carrier_id) {
    return { assigned: true, skipped: 'already_assigned' };
  }

  const trip = await findRouteMatchedTrip(
    admin,
    String(existing.origin_name ?? ''),
    String(existing.destination_name ?? ''),
  );
  if (!trip) {return { assigned: false, reason: 'no_matching_trip' };}

  return await claimTripSlotAndAssign(admin, packageId, trip, 'outbox');
}

function parsePackageEvent(body: Record<string, unknown>): { eventId: string; topic: string; packageId: string; payload: Record<string, unknown> } | { error: string } {
  const eventId = typeof body.id === 'string' ? body.id.trim() : '';
  if (!eventId || eventId.length > 128) {return { error: 'Missing required field: id' };}

  const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
  if (!topic) {return { error: 'Missing required field: topic' };}
  if (topic !== 'packages.created' && topic !== 'packages.location-updated') {
    return { error: `Unsupported topic: ${topic}` };
  }

  const payload = (body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload))
    ? body.payload as Record<string, unknown>
    : null;
  if (!payload) {return { error: 'Missing required field: payload' };}

  const packageId = typeof payload.packageId === 'string' ? payload.packageId.trim() : '';
  if (!packageId) {return { error: 'Missing required field: payload.packageId' };}

  return { eventId, topic, packageId, payload };
}

async function handleEventRequest(request: Request): Promise<Response> {
  if (!SUPABASE_SERVICE_ROLE_KEY) {return json({ error: 'Server misconfigured' }, 500);}
  if (!isServiceRoleRequest(request)) {return json({ error: 'Unauthorized' }, 401);}

  const parsed = parsePackageEvent(await request.json().catch(() => ({})) as Record<string, unknown>);
  if ('error' in parsed) {return json({ error: parsed.error }, 400);}

  const { eventId, topic, packageId, payload } = parsed;
  const admin = getAdminClient();

  try {
    if (topic === 'packages.location-updated') {
      const location = typeof payload.location === 'string' ? payload.location.slice(0, 500) : null;
      const { error } = await admin.from('packages').update({ current_location: location, updated_at: new Date().toISOString() }).eq('package_id', packageId);
      if (error) {throw new Error(error.message);}
      return json({ ok: true, topic, packageId });
    }

    const result = await assignPackageToOpenTrip(admin, packageId);
    return json({ ok: true, topic, packageId, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(JSON.stringify({ level: 'error', service: 'package-service', message: 'event handler failed', eventId, topic, detail: message }));
    return json({ error: 'Event handler failed' }, 500);
  }
}

async function authenticateRequest(request: Request) {
  const authorization = request.headers.get('Authorization') ?? '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!token) {return { error: json({ error: 'Missing bearer token' }, 401) };}
  const admin = getAdminClient();
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) {return { error: json({ error: 'Invalid auth token' }, 401) };}
  const { data: byAuthUser, error: byAuthError } = await admin.from('users').select('*').eq('auth_user_id', authData.user.id).maybeSingle();
  if (byAuthError) {return { error: json({ error: byAuthError.message }, 500) };}
  let canonicalUser = byAuthUser;
  if (!canonicalUser) {
    const fallback = await admin.from('users').select('*').eq('id', authData.user.id).maybeSingle();
    canonicalUser = fallback.data;
    if (fallback.error || !canonicalUser) {return { error: json({ error: 'User not found' }, 404) };}
  }
  return { admin, authUser: authData.user, canonicalUser };
}

function mapPackageRow(row: Record<string, unknown>) {
  // Strip verification code hashes -- never send stored hashes to clients.
  // deno-lint-ignore no-unused-vars
  const { pickup_verification_code, delivery_verification_code, ...rest } = row as Record<string, unknown>;
  return {
    ...rest,
    id: String(row.package_id ?? row.id ?? ''),
    package_id: String(row.package_id ?? row.id ?? ''),
    tracking_number: String(row.tracking_number ?? ''),
    status: String(row.status ?? 'posted'),
    delivery_fee: toNumber(row.delivery_fee ?? row.fee_amount, 0),
    fee_amount: toNumber(row.fee_amount ?? row.delivery_fee, 0),
  };
}

async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Generate a 6-digit random code and return { plain, hash } salted by trackingNumber. */
async function generateVerificationCode(salt: string): Promise<{ plain: string; hash: string }> {
  const span = 1_000_000;
  const limit = Math.floor(0x1_0000_0000 / span) * span;
  const array = new Uint32Array(1);
  let v = 0;
  do {
    crypto.getRandomValues(array);
    v = array[0] ?? 0;
  } while (v >= limit);
  const plain = String(v % span).padStart(6, '0');
  const hash = await sha256Hex(`${salt}:${plain}`);
  return { plain, hash };
}

/** Compare a user-supplied code against either salted or legacy unsalted digest. */
async function verifyCodeDigest(plain: string, storedHash: string, salt: string): Promise<boolean> {
  const saltedDigest = await sha256Hex(`${salt}:${plain}`);
  if (constantTimeEqual(saltedDigest, storedHash)) {return true;}
  const legacyDigest = await sha256Hex(plain);
  return constantTimeEqual(legacyDigest, storedHash);
}

function parseEntityRoute(path: string, prefix: string) {
  const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`^/${escapedPrefix}/([^/]+)(?:/([^/]+))?$`).exec(path);
  if (!match) {return null;}
  return { id: decodeURIComponent(match[1]), action: match[2] ? decodeURIComponent(match[2]) : null };
}

const coordsSchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
}).strip();

const createPackageSchema = z.object({
  receiver_name: z.string().trim().min(2).max(120),
  receiver_phone: z.string().trim().min(7).max(20),
  origin_name: z.string().trim().min(2).max(160).optional(),
  from: z.string().trim().min(2).max(160).optional(),
  destination_name: z.string().trim().min(2).max(160).optional(),
  to: z.string().trim().min(2).max(160).optional(),
  origin_coords: coordsSchema.optional(),
  destination_coords: coordsSchema.optional(),
  size: z.enum(['small', 'medium', 'large', 'xlarge']).default('medium'),
  weight: z.coerce.number().min(0).max(100).default(0),
  description: z.string().trim().max(500).default(''),
  declared_value: z.coerce.number().min(0).max(10000).default(0),
  fragile: z.coerce.boolean().default(false),
  trip_id: z.string().trim().min(1).max(128).optional(),
  package_type: z.enum(['delivery', 'return']).default('delivery'),
}).strip();

const verifyCodeSchema = z.object({
  code: z.string().trim().regex(/^[0-9]{6}$/),
  photo: z.string().trim().max(1000).optional(),
}).strip();

const assignTripSchema = z.object({
  tripId: z.string().trim().min(1).max(128),
}).strip();

const disputePackageSchema = z.object({
  reason: z.string().trim().min(5).max(500),
}).strip();

function zodFail(result: { success: boolean; error?: z.ZodError }): Response {
  const first = result.error?.issues?.[0];
  const field = first?.path?.join('.') ?? 'body';
  return json({ error: `Invalid request: ${field} ${first?.message ?? 'is invalid'}.` }, 400);
}

/** Shared delivery verification + atomic settlement handler for both
 *  `/verify-delivery` and legacy `/deliver`. */
async function confirmDeliveryWithCode(
  admin: AdminClient,
  canonicalUserId: string,
  packageId: string,
  submittedCode: string,
  photo?: string,
): Promise<Response> {
  const rl = await checkDbRateLimit(
    SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY,
    canonicalUserId,
    `package-verify-delivery:${packageId}`,
    { maxAttempts: 10, windowMinutes: 10 },
  );
  if (!rl.allowed) {return json({ error: 'Too many verification attempts. Please wait before retrying.' }, 429);}

  const { data: pkg, error: pkgErr } = await admin
    .from('packages')
    .select('package_id, tracking_number, sender_id, carrier_id, trip_id, delivery_verification_code, pickup_verified, delivery_verified, status, escrow_status')
    .eq('package_id', packageId)
    .maybeSingle();
  if (pkgErr) {return json({ error: 'Internal server error' }, 500);}
  if (!pkg) {return json({ error: 'Package not found' }, 404);}

  const { isCarrier, driverId } = await isCarrierForPackage(admin, pkg.carrier_id, canonicalUserId);
  if (!isCarrier) {return json({ error: 'Only the assigned carrier may confirm delivery.' }, 403);}
  if (pkg.delivery_verified) {
    if (pkg.status === 'delivered') {
      const { data: alreadyDelivered, error: reloadError } = await admin
        .from('packages')
        .select('*')
        .eq('package_id', packageId)
        .maybeSingle();
      if (reloadError || !alreadyDelivered) {return json({ error: 'Internal server error' }, 500);}
      return json({
        ok: true,
        alreadyDelivered: true,
        package: mapPackageRow(alreadyDelivered),
        payout: alreadyDelivered.escrow_status === 'released' ? 'released' : 'unpaid',
      });
    }
    return json({ error: 'Delivery already verified.' }, 409);
  }
  if (pkg.status === 'cancelled' || pkg.status === 'disputed') {
    return json({ error: `Cannot deliver a ${pkg.status} package.` }, 409);
  }
  if (!pkg.pickup_verified) {return json({ error: 'Pickup must be verified before confirming delivery.' }, 409);}
  if (!pkg.delivery_verification_code) {return json({ error: 'No delivery code set for this package.' }, 409);}

  const validCode = await verifyCodeDigest(
    submittedCode,
    String(pkg.delivery_verification_code),
    String(pkg.tracking_number ?? ''),
  );
  if (!validCode) {return json({ error: 'Invalid delivery code.' }, 400);}

  const resolvedDriverId = driverId ?? await resolveDriverIdForUser(admin, String(pkg.carrier_id ?? ''));
  if (!resolvedDriverId) {return json({ error: 'Carrier driver record not found.' }, 409);}

  // Persist optional delivery evidence before settlement; the payout RPC then
  // commits escrow release, delivery state, and the audit event atomically.
  if (photo) {
    const { error: photoError } = await admin
      .from('packages')
      .update({ delivery_photo: photo })
      .eq('package_id', packageId);
    if (photoError) {return json({ error: 'Internal server error' }, 500);}
  }

  let payoutStatus: 'released' | 'unpaid' = 'unpaid';
  if (pkg.escrow_status === 'escrowed') {
    const { error: settleErr } = await admin.rpc('app_confirm_package_delivery', {
      p_package_id: packageId,
      p_driver_id: resolvedDriverId,
    });
    if (settleErr) {return json({ error: 'Internal server error' }, 500);}
    payoutStatus = 'released';
  }

  if (payoutStatus === 'released') {
    // The database RPC already committed delivery state, escrow release, and
    // the audit event with the driver credit. Do not perform a second state write.
    const { data: completed, error: reloadError } = await admin
      .from('packages')
      .select('*')
      .eq('package_id', packageId)
      .maybeSingle();
    if (reloadError || !completed) {return json({ error: 'Internal server error' }, 500);}
    return json({ ok: true, package: mapPackageRow(completed), payout: payoutStatus });
  }

  const now = new Date().toISOString();
  const { data, error } = await admin
    .from('packages')
    .update({
      delivery_verified: true,
      status: 'delivered',
      delivered_at: now,
      delivery_verified_at: now,
    })
    .eq('package_id', packageId)
    .select('*')
    .single();
  if (error) {return json({ error: 'Internal server error' }, 500);}

  const { error: eventError } = await admin.from('package_events').insert({
    package_id: packageId,
    event_type: 'delivery_verified',
    event_status: 'delivered',
    notes: JSON.stringify({ payout: payoutStatus, photo: Boolean(photo) }),
  });
  if (eventError) {return json({ error: 'Internal server error' }, 500);}

  return json({ ok: true, package: mapPackageRow(data), payout: payoutStatus });
}

// eslint-disable-next-line complexity
async function handlePackageRequest(request: Request, path: string) {
  const auth = await authenticateRequest(request);
  if ('error' in auth) {return auth.error;}

  if (request.method === 'POST' && path === '/packages') {
    const rawBody = await request.json().catch(() => ({}));
    const parsedBody = createPackageSchema.safeParse(rawBody);
    if (!parsedBody.success) {return zodFail(parsedBody as { success: boolean; error: z.ZodError });}
    const body = parsedBody.data;

    const originName = String(body.origin_name ?? body.from ?? '').trim();
    const destinationName = String(body.destination_name ?? body.to ?? '').trim();
    if (!originName || !destinationName) {
      return json({ error: 'Invalid request: origin_name and destination_name are required.' }, 400);
    }
    if (originName.toLowerCase() === destinationName.toLowerCase()) {
      return json({ error: 'Invalid request: origin and destination must be different.' }, 400);
    }

    const rl = await checkDbRateLimit(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, auth.canonicalUser.id, 'package-create', { maxAttempts: 10, windowMinutes: 60 });
    if (!rl.allowed) {return json({ error: 'Too many package requests. Please wait before creating another.' }, 429);}

    const packageFee = calculatePackageDeliveryFee(body.weight, {
      originName,
      destinationName,
      size: body.size,
      fragile: body.fragile,
      declaredValue: body.declared_value,
    });
    const { platformFee, driverEarning } = calculatePackageCommission(packageFee);
    const trackingNumber = `WSL-PKG-${crypto.randomUUID().split('-')[0].slice(0, 8).toUpperCase()}`;
    const [pickupCode, deliveryCode] = await Promise.all([
      generateVerificationCode(trackingNumber),
      generateVerificationCode(trackingNumber),
    ]);

    const { data, error } = await auth.admin.from('packages').insert({
      tracking_number: trackingNumber,
      qr_code: trackingNumber,
      sender_id: auth.canonicalUser.id,
      receiver_name: body.receiver_name,
      receiver_phone: body.receiver_phone,
      origin_name: originName,
      origin_location: body.origin_coords ? `SRID=4326;POINT(${body.origin_coords.lng} ${body.origin_coords.lat})` : null,
      destination_name: destinationName,
      destination_location: body.destination_coords ? `SRID=4326;POINT(${body.destination_coords.lng} ${body.destination_coords.lat})` : null,
      size: body.size,
      weight_kg: toNumber(body.weight, 0),
      description: body.description,
      declared_value: toNumber(body.declared_value, 0),
      fragile: Boolean(body.fragile),
      delivery_fee: packageFee,
      fee_amount: packageFee,
      platform_fee: platformFee,
      driver_earning: driverEarning,
      escrow_status: 'pending',
      status: 'posted',
      pickup_verification_code: pickupCode.hash,
      delivery_verification_code: deliveryCode.hash,
    }).select('*').single();
    if (error) {return json({ error: 'Failed to create package' }, 500);}

    let latestRow = data;
    const packageId = String(data.package_id ?? data.id ?? '');
    const trip = await findRouteMatchedTrip(auth.admin, originName, destinationName, body.trip_id);
    if (trip) {
      const assigned = await claimTripSlotAndAssign(auth.admin, packageId, trip, 'create');
      if (assigned.assigned) {
        const { data: refreshed } = await auth.admin.from('packages').select('*').eq('package_id', packageId).maybeSingle();
        if (refreshed) {latestRow = refreshed;}
      }
    }

    if (body.package_type === 'return') {
      await auth.admin.from('package_events').insert({
        package_id: packageId,
        event_type: 'return_requested',
        event_status: String(latestRow.status ?? 'posted'),
        notes: JSON.stringify({ package_type: 'return' }),
      });
    }

    return json({
      package: mapPackageRow(latestRow),
      // Plain codes returned ONCE to the sender -- never stored, never re-sent.
      pickup_code: pickupCode.plain,
      delivery_code: deliveryCode.plain,
      pickup_verification_code: pickupCode.plain,
      delivery_verification_code: deliveryCode.plain,
    });
  }

  const packageRoute = parseEntityRoute(path, 'packages');
  const isListKeyword = ['sender', 'carrier', 'track'].includes(String(packageRoute?.id));
  if (request.method === 'GET' && packageRoute?.id && !isListKeyword && !packageRoute.action) {
    const { data, error } = await auth.admin.from('packages').select('*').eq('package_id', packageRoute.id).maybeSingle();
    if (error) {return json({ error: 'Internal server error' }, 500);}
    if (!data) {return json({ error: 'Package not found' }, 404);}
    const { isCarrier } = await isCarrierForPackage(auth.admin, data.carrier_id, auth.canonicalUser.id);
    const isOwner = data.sender_id === auth.canonicalUser.id || isCarrier;
    if (!isOwner) {return json({ error: 'Not authorized to view this package.' }, 403);}
    return json(mapPackageRow(data));
  }

  if (request.method === 'GET' && path.startsWith('/packages/sender/')) {
    const userId = path.split('/packages/sender/')[1]?.split('/')[0];
    if (!userId) {return json({ error: 'User ID required' }, 400);}
    if (userId !== auth.canonicalUser.id && userId !== auth.authUser.id) {
      return json({ error: 'Not authorized to view these packages.' }, 403);
    }
    const { data, error } = await auth.admin.from('packages').select('*').eq('sender_id', auth.canonicalUser.id).order('created_at', { ascending: false });
    if (error) {return json({ error: 'Internal server error' }, 500);}
    return json((Array.isArray(data) ? data : []).map(mapPackageRow));
  }

  if (request.method === 'GET' && path.startsWith('/packages/carrier/')) {
    const userId = path.split('/packages/carrier/')[1]?.split('/')[0];
    if (!userId) {return json({ error: 'User ID required' }, 400);}
    const driverId = await resolveDriverIdForUser(auth.admin, auth.canonicalUser.id);
    if (userId !== auth.canonicalUser.id && userId !== auth.authUser.id && userId !== driverId) {
      return json({ error: 'Not authorized to view these packages.' }, 403);
    }
    const carrierKeys = [auth.canonicalUser.id, driverId].filter(Boolean) as string[];
    const { data, error } = await auth.admin.from('packages').select('*').in('carrier_id', carrierKeys).order('created_at', { ascending: false });
    if (error) {return json({ error: 'Internal server error' }, 500);}
    return json((Array.isArray(data) ? data : []).map(mapPackageRow));
  }

  if (request.method === 'GET' && path.startsWith('/packages/track/')) {
    const trackingId = decodeURIComponent(path.split('/packages/track/')[1] ?? '').trim().toUpperCase();
    if (!trackingId) {return json({ error: 'Tracking ID required' }, 400);}
    const { data, error } = await auth.admin.from('packages').select('*').eq('tracking_number', trackingId).maybeSingle();
    if (error) {return json({ error: 'Internal server error' }, 500);}
    if (!data) {return json({ error: 'Package not found' }, 404);}
    const { isCarrier } = await isCarrierForPackage(auth.admin, data.carrier_id, auth.canonicalUser.id);
    const isOwner = data.sender_id === auth.canonicalUser.id || isCarrier;
    if (!isOwner) {return json({ error: 'Not authorized to view this package.' }, 403);}
    return json(mapPackageRow(data));
  }

  if (request.method === 'POST' && packageRoute?.id && packageRoute.action === 'assign-to-trip') {
    const rawBody = await request.json().catch(() => ({}));
    const parsedBody = assignTripSchema.safeParse(rawBody);
    if (!parsedBody.success) {return zodFail(parsedBody as { success: boolean; error: z.ZodError });}

    const { data: pkg, error: pkgErr } = await auth.admin
      .from('packages')
      .select('package_id, sender_id, carrier_id, status, trip_id')
      .eq('package_id', packageRoute.id)
      .maybeSingle();
    if (pkgErr) {return json({ error: 'Internal server error' }, 500);}
    if (!pkg) {return json({ error: 'Package not found' }, 404);}

    const { isCarrier } = await isCarrierForPackage(auth.admin, pkg.carrier_id, auth.canonicalUser.id);
    if (pkg.sender_id !== auth.canonicalUser.id && !isCarrier) {
      return json({ error: 'Not authorized to assign this package.' }, 403);
    }
    if (pkg.trip_id) {return json({ error: 'Package is already assigned to a trip.' }, 409);}

    const { data: trip, error: tripErr } = await auth.admin
      .from('trips')
      .select('trip_id, driver_id, package_slots_remaining, trip_status, allow_packages, origin_city, destination_city')
      .eq('trip_id', parsedBody.data.tripId)
      .maybeSingle();
    if (tripErr) {return json({ error: 'Internal server error' }, 500);}
    if (!trip) {return json({ error: 'Trip not found' }, 404);}
    if (!trip.allow_packages || trip.trip_status !== 'open' || toNumber(trip.package_slots_remaining, 0) <= 0) {
      return json({ error: 'Trip is not available for package assignment.' }, 409);
    }

    const result = await claimTripSlotAndAssign(auth.admin, packageRoute.id, trip as TripCandidate, 'manual');
    if (!result.assigned) {return json({ error: 'No package slots remaining on this trip.' }, 409);}
    const { data: updated } = await auth.admin.from('packages').select('*').eq('package_id', packageRoute.id).single();
    return json(mapPackageRow(updated));
  }

  if (request.method === 'POST' && packageRoute?.id && packageRoute.action === 'cancel') {
    const { data: pkg, error: pkgErr } = await auth.admin
      .from('packages')
      .select('package_id, sender_id, trip_id, status, pickup_verified, escrow_status')
      .eq('package_id', packageRoute.id)
      .maybeSingle();
    if (pkgErr) {return json({ error: 'Internal server error' }, 500);}
    if (!pkg) {return json({ error: 'Package not found' }, 404);}
    if (pkg.sender_id !== auth.canonicalUser.id) {
      return json({ error: 'Only the sender may cancel this package.' }, 403);
    }
    if (pkg.pickup_verified || ['in_transit', 'picked_up', 'delivered', 'cancelled'].includes(String(pkg.status))) {
      return json({ error: 'Package can no longer be cancelled.' }, 409);
    }

    if (pkg.trip_id) {
      const { data: trip } = await auth.admin
        .from('trips')
        .select('package_slots_remaining')
        .eq('trip_id', pkg.trip_id)
        .maybeSingle();
      if (trip) {
        const remaining = toNumber(trip.package_slots_remaining, 0);
        await auth.admin
          .from('trips')
          .update({ package_slots_remaining: remaining + 1 })
          .eq('trip_id', pkg.trip_id)
          .eq('package_slots_remaining', remaining);
      }
    }

    let refunded = false;
    if (pkg.escrow_status === 'escrowed') {
      const { error: refundErr } = await auth.admin.rpc('app_refund_package_escrow', {
        p_package_id: packageRoute.id,
      });
      if (refundErr) {return json({ error: 'Failed to refund package escrow' }, 500);}
      refunded = true;
    }

    const nextEscrow = refunded ? 'refunded' : pkg.escrow_status;
    const { data, error } = await auth.admin
      .from('packages')
      .update({ status: 'cancelled', escrow_status: nextEscrow })
      .eq('package_id', packageRoute.id)
      .select('*')
      .single();
    if (error) {return json({ error: 'Internal server error' }, 500);}

    await auth.admin.from('package_events').insert({
      package_id: packageRoute.id,
      event_type: 'cancelled',
      event_status: 'cancelled',
      notes: JSON.stringify({ refunded }),
    });

    return json({ ok: true, package: mapPackageRow(data), refunded });
  }

  if (request.method === 'POST' && packageRoute?.id && packageRoute.action === 'dispute') {
    const rawBody = await request.json().catch(() => ({}));
    const parsedDispute = disputePackageSchema.safeParse(rawBody);
    if (!parsedDispute.success) {return zodFail(parsedDispute as { success: boolean; error: z.ZodError });}

    const { data: pkg, error: pkgErr } = await auth.admin
      .from('packages')
      .select('package_id, sender_id, carrier_id, status')
      .eq('package_id', packageRoute.id)
      .maybeSingle();
    if (pkgErr) {return json({ error: 'Internal server error' }, 500);}
    if (!pkg) {return json({ error: 'Package not found' }, 404);}

    const { isCarrier } = await isCarrierForPackage(auth.admin, pkg.carrier_id, auth.canonicalUser.id);
    if (pkg.sender_id !== auth.canonicalUser.id && !isCarrier) {
      return json({ error: 'Not authorized to dispute this package.' }, 403);
    }
    if (['delivered', 'cancelled', 'disputed'].includes(String(pkg.status))) {
      return json({ error: `Package cannot be disputed in ${pkg.status} state.` }, 409);
    }

    const { data, error } = await auth.admin
      .from('packages')
      .update({ status: 'disputed' })
      .eq('package_id', packageRoute.id)
      .select('*')
      .single();
    if (error) {return json({ error: 'Internal server error' }, 500);}

    await auth.admin.from('package_events').insert({
      package_id: packageRoute.id,
      event_type: 'dispute_opened',
      event_status: 'disputed',
      notes: JSON.stringify({ reason: parsedDispute.data.reason, by: auth.canonicalUser.id }),
    });

    return json({ ok: true, package: mapPackageRow(data) });
  }

  if (request.method === 'POST' && packageRoute?.id && packageRoute.action === 'verify-pickup') {
    const rawBody = await request.json().catch(() => ({}));
    const parsedCode = verifyCodeSchema.safeParse(rawBody);
    if (!parsedCode.success) {return zodFail(parsedCode as { success: boolean; error: z.ZodError });}

    const rl = await checkDbRateLimit(
      SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY,
      auth.canonicalUser.id,
      `package-verify-pickup:${packageRoute.id}`,
      { maxAttempts: 10, windowMinutes: 10 },
    );
    if (!rl.allowed) {return json({ error: 'Too many verification attempts. Please wait before retrying.' }, 429);}

    const { data: pkg, error: pkgErr } = await auth.admin
      .from('packages')
      .select('package_id, tracking_number, sender_id, carrier_id, pickup_verification_code, pickup_verified, status')
      .eq('package_id', packageRoute.id)
      .maybeSingle();
    if (pkgErr) {return json({ error: 'Internal server error' }, 500);}
    if (!pkg) {return json({ error: 'Package not found' }, 404);}

    const { isCarrier } = await isCarrierForPackage(auth.admin, pkg.carrier_id, auth.canonicalUser.id);
    if (!isCarrier) {return json({ error: 'Only the assigned carrier may confirm pickup.' }, 403);}
    if (pkg.pickup_verified) {return json({ error: 'Pickup already verified.' }, 409);}
    if (pkg.status === 'cancelled') {return json({ error: 'Cancelled package cannot be picked up.' }, 409);}
    if (!pkg.pickup_verification_code) {return json({ error: 'No pickup code set for this package.' }, 409);}

    const validCode = await verifyCodeDigest(
      parsedCode.data.code,
      String(pkg.pickup_verification_code),
      String(pkg.tracking_number ?? ''),
    );
    if (!validCode) {return json({ error: 'Invalid pickup code.' }, 400);}

    const now = new Date().toISOString();
    const { data, error } = await auth.admin
      .from('packages')
      .update({
        pickup_verified: true,
        status: 'in_transit',
        pickup_verified_at: now,
        ...(parsedCode.data.photo ? { pickup_photo: parsedCode.data.photo } : {}),
      })
      .eq('package_id', packageRoute.id)
      .select('*')
      .single();
    if (error) {return json({ error: 'Internal server error' }, 500);}

    await auth.admin.from('package_events').insert({
      package_id: packageRoute.id,
      event_type: 'pickup_verified',
      event_status: 'in_transit',
      notes: JSON.stringify({ photo: Boolean(parsedCode.data.photo) }),
    });

    return json({ ok: true, package: mapPackageRow(data) });
  }

  if (request.method === 'POST' && packageRoute?.id && packageRoute.action === 'verify-delivery') {
    const rawBody = await request.json().catch(() => ({}));
    const parsedCode = verifyCodeSchema.safeParse(rawBody);
    if (!parsedCode.success) {return zodFail(parsedCode as { success: boolean; error: z.ZodError });}
    return await confirmDeliveryWithCode(
      auth.admin,
      auth.canonicalUser.id,
      packageRoute.id,
      parsedCode.data.code,
      parsedCode.data.photo,
    );
  }

  if (request.method === 'POST' && packageRoute?.id && packageRoute.action === 'deliver') {
    const rawBody = await request.json().catch(() => ({}));
    const parsedCode = verifyCodeSchema.safeParse(rawBody);
    if (!parsedCode.success) {return zodFail(parsedCode as { success: boolean; error: z.ZodError });}
    return await confirmDeliveryWithCode(
      auth.admin,
      auth.canonicalUser.id,
      packageRoute.id,
      parsedCode.data.code,
      parsedCode.data.photo,
    );
  }

  return undefined;
}

Deno.serve(async (request: Request) => {
  const headers = buildResponseHeaders(request);
  headers.set('X-Api-Version', 'v1');
  if (request.method === 'OPTIONS') {return new Response(null, { status: 204, headers });}

  const startedAt = Date.now();
  try {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^.*package-service/, '') || '/';
    log.info('package-service.request', { method: request.method, path });
    let response: Response | undefined;

    if (path === '/events') {
      response = await handleEventRequest(request);
    } else if (path.startsWith('/packages')) {
      response = await handlePackageRequest(request, path);
      if (!response) {response = json({ error: 'Not found' }, 404);}
    } else if (path === '/health') {
      response = json({ status: 'ok', service: 'package-service', timestamp: new Date().toISOString() });
    } else {
      response = json({ error: 'Not found', service: 'package-service' }, 404);
    }

    const finalHeaders = new Headers(response.headers);
    headers.forEach((value, key) => finalHeaders.set(key, value));
    const finalResponse = new Response(response.body, { status: response.status, headers: finalHeaders });
    log.info('package-service.response', { status: response.status, durationMs: Date.now() - startedAt });
    return finalResponse;
  } catch (err) {
    log.error('package-service.unhandled', { error: err instanceof Error ? err.message : String(err) });
    const finalHeaders = new Headers({ 'Content-Type': 'application/json' });
    headers.forEach((value, key) => finalHeaders.set(key, value));
    return new Response(JSON.stringify({ error: 'Internal server error', requestId: crypto.randomUUID() }), { status: 500, headers: finalHeaders });
  }
});
