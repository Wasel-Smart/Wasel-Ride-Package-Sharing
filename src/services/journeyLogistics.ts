import { API_URL, createEdgeHeaders, fetchWithRetry, getAuthDetails } from './core';
import { supabase } from '../utils/supabase/client';
import { isLocalOnlySession } from '../utils/localSession';
import {
  createDirectPackage,
  getDirectPackageByTrackingId,
  updateDirectPackageStatus,
} from './directSupabase';
import { trackGrowthEvent } from './growthEngine';
import { tripsAPI } from './trips';

const PACKAGE_SUBMIT_ERROR_PREFIX = 'Package request could not be submitted.';

/** Error raised when the edge answered with a non-2xx status. Carries the HTTP
 *  status so the caller can tell a rejection apart from a network failure. */
class PackageServerError extends Error {
  readonly status: number;

  constructor ( message: string, status: number ) {
    super( message );
    this.name = 'PackageServerError';
    this.status = status;
  }
}

/**
 * Turn the real failure into a user-safe message. The previous implementation
 * replaced every failure (CORS block, missing config, expired session, 429,
 * 5xx) with "check your connection", which made each one look identical and
 * hid the actual cause. The original error is always kept on `cause` and
 * logged in development.
 */
function describePackageSubmitError ( error: unknown ): string {
  if ( error instanceof PackageServerError ) {
    if ( error.status === 401 ) {
      return `${ PACKAGE_SUBMIT_ERROR_PREFIX } Your session is not valid. Please sign in again.`;
    }
    if ( error.status === 429 ) {
      return `${ PACKAGE_SUBMIT_ERROR_PREFIX } Too many package requests. Please try again later.`;
    }
    return `${ PACKAGE_SUBMIT_ERROR_PREFIX } ${ error.message }`;
  }

  if ( error instanceof Error ) {
    if ( /session expired/i.test( error.message ) ) {
      return `${ PACKAGE_SUBMIT_ERROR_PREFIX } Your session expired. Please sign in again.`;
    }
    if ( /not initialised|not configured|invalid or unauthorized url/i.test( error.message ) ) {
      return `${ PACKAGE_SUBMIT_ERROR_PREFIX } The service is not available right now.`;
    }
  }

  return `${ PACKAGE_SUBMIT_ERROR_PREFIX } Please check your connection and try again.`;
}

export interface PostedRide {
  id: string;
  ownerId?: string;
  from: string;
  to: string;
  date: string;
  time: string;
  seats: number;
  price: number;
  gender: string;
  prayer: boolean;
  carModel: string;
  note: string;
  acceptsPackages: boolean;
  packageCapacity: 'small' | 'medium' | 'large';
  packageNote: string;
  createdAt: string;
  status?: 'active' | 'cancelled' | 'completed';
}

export type PackageStatus = 'searching' | 'matched' | 'in_transit' | 'delivered' | 'cancelled' | 'disputed';

export interface PackageVerification {
  senderCodeSharedAt?: string;
  riderPickupConfirmedAt?: string;
  receiverDeliveryConfirmedAt?: string;
}

export interface PackageRequest {
  id: string;
  trackingId: string;
  handoffCode: string;
  /** Canonical package_id on the edge. Required for the verify-pickup /
   *  verify-delivery handoff calls; absent for local-only demo packages. */
  backendPackageId?: string;
  /** Single-use 6-digit code the sender gives the driver at pickup.
   *  Returned once by the edge at creation; never sent again. */
  pickupCode?: string;
  /** Single-use 6-digit code the sender gives the receiver for delivery.
   *  Returned once by the edge at creation; never sent again. */
  deliveryCode?: string;
  from: string;
  to: string;
  weight: string;
  note: string;
  packageType: 'delivery' | 'return';
  recipientName?: string;
  recipientPhone?: string;
  matchedRideId?: string;
  matchedDriver?: string;
  status: PackageStatus;
  createdAt: string;
  verification: PackageVerification;
  timeline: Array<{ label: string; complete: boolean }>;
}

const RIDES_KEY = 'wasel-connected-rides';
const PACKAGES_KEY = 'wasel-connected-packages';
const PACKAGE_LIMIT = 50;
const RIDE_LIMIT = 50;

function readList<T> ( key: string ): T[] {
  if ( typeof window === 'undefined' ) { return []; }
  try {
    const raw = window.localStorage.getItem( key );
    const parsed = raw ? JSON.parse( raw ) : [];
    return Array.isArray( parsed ) ? parsed : [];
  } catch {
    return [];
  }
}

function writeList<T> ( key: string, list: T[] ): void {
  if ( typeof window === 'undefined' ) { return; }
  window.localStorage.setItem( key, JSON.stringify( list ) );
}

function makeId ( prefix: string ): string {
  return `${ prefix }-${ crypto.randomUUID() }`;
}

function generateHandoffCode (): string {
  return `HC-${ crypto.randomUUID().replace( /-/g, '' ).slice( 0, 6 ).toUpperCase() }`;
}

function pickDriverName ( carModel: string ): string {
  if ( !carModel.trim() ) { return 'Wasel Captain'; }
  return `${ carModel.split( ' ' )[ 0 ] } Captain`;
}

function parseWeight ( weight: string ): number {
  const matches = weight.match( /\d+(?:\.\d+)?/g );
  if ( !matches ) { return 0.5; }
  const values = matches.map( Number ).filter( value => Number.isFinite( value ) );
  if ( !values.length ) { return 0.5; }
  return Math.max( ...values );
}

function sanitizeWeight ( weight: string ): string {
  return weight.trim() || '<1 kg';
}

function sanitizePhone ( phone?: string ): string | undefined {
  const sanitized = ( phone ?? '' ).replace( /[^\d+]/g, '' ).trim();
  return sanitized || undefined;
}

function sortByCreatedAtDesc<T extends { createdAt: string }> ( items: T[] ): T[] {
  return [ ...items ].sort( ( a, b ) => {
    const left = new Date( a.createdAt ).getTime();
    const right = new Date( b.createdAt ).getTime();
    return ( Number.isFinite( right ) ? right : 0 ) - ( Number.isFinite( left ) ? left : 0 );
  } );
}

function normalizeStatus ( value: unknown, matchedRideId?: string ): PackageStatus {
  const status = String( value ?? '' ).toLowerCase();
  if ( status === 'disputed' ) { return 'disputed'; }
  if ( status === 'cancelled' ) { return 'cancelled'; }
  if ( status === 'delivered' ) { return 'delivered'; }
  if ( status === 'in_transit' || status === 'picked_up' ) { return 'in_transit'; }
  if (
    status === 'searching' ||
    status === 'pending' ||
    status === 'requested' ||
    status === 'queued'
  ) {
    return matchedRideId ? 'matched' : 'searching';
  }
  if ( status === 'matched' || status === 'assigned' || status === 'accepted' ) { return 'matched'; }
  return matchedRideId ? 'matched' : 'searching';
}

function buildTimeline (
  status: PackageStatus,
  matchedRideId?: string,
  verification: PackageVerification = {},
): Array<{ label: string; complete: boolean }> {
  const matched = Boolean( matchedRideId ) || status !== 'searching';
  const senderShared = Boolean( verification.senderCodeSharedAt );
  const inTransit =
    Boolean( verification.riderPickupConfirmedAt ) ||
    status === 'in_transit' ||
    status === 'delivered';
  const delivered = Boolean( verification.receiverDeliveryConfirmedAt ) || status === 'delivered';

  return [
    { label: 'Request received', complete: true },
    {
      label: matched ? 'Matched to a rider trip' : 'Searching for a rider trip',
      complete: matched,
    },
    { label: 'Sender shared OTP handoff code', complete: senderShared },
    { label: 'Rider pickup confirmed', complete: inTransit },
    { label: 'Receiver delivery confirmed', complete: delivered },
  ];
}

function pickString ( values: unknown[], fallback = '' ): string {
  for ( const v of values ) {
    if ( v !== undefined && v !== null && String( v ).trim() !== '' ) {
      return String( v ).trim();
    }
  }
  return fallback;
}

function pickNumber ( values: unknown[], fallback = 0 ): number {
  for ( const v of values ) {
    if ( v !== undefined && v !== null && !Number.isNaN( Number( v ) ) ) {
      return Number( v );
    }
  }
  return fallback;
}

function resolveRideStatus ( status: unknown, fallback?: string ): PostedRide['status'] {
  if ( status === 'cancelled' || status === 'completed' ) {
    return status;
  }
  return ( fallback as PostedRide['status'] ) ?? 'active';
}

function resolvePackageVerification (
  raw: Record<string, unknown>,
  fallback?: PackageVerification,
): PackageVerification {
  const senderCodeSharedAt =
    pickString( [
      raw.sender_code_shared_at,
      raw.senderCodeSharedAt,
      fallback?.senderCodeSharedAt,
    ] ) || undefined;

  const riderPickupConfirmedAt =
    pickString( [
      raw.rider_pickup_confirmed_at,
      raw.pickup_verified_at,
      raw.riderPickupConfirmedAt,
      fallback?.riderPickupConfirmedAt,
    ] ) || undefined;

  const receiverDeliveryConfirmedAt =
    pickString( [
      raw.receiver_delivery_confirmed_at,
      raw.delivery_verified_at,
      raw.delivered_at,
      raw.receiverDeliveryConfirmedAt,
      fallback?.receiverDeliveryConfirmedAt,
    ] ) || undefined;

  return { senderCodeSharedAt, riderPickupConfirmedAt, receiverDeliveryConfirmedAt };
}

function normalizeServerRide ( raw: Record<string, unknown>, fallback: PostedRide ): PostedRide {
  const id = pickString( [ raw.id ], String( fallback.id ) );
  const from = pickString( [ raw.from_location, raw.from ], fallback.from );
  const to = pickString( [ raw.to_location, raw.to ], fallback.to );
  const date = pickString( [ raw.departure_date, raw.date ], fallback.date );
  const time = pickString( [ raw.departure_time, raw.time ], fallback.time );
  const seats = pickNumber( [ raw.available_seats, raw.total_seats, raw.seats ], fallback.seats );
  const price = pickNumber( [ raw.price_per_seat, raw.price ], fallback.price );
  const carModel = pickString( [ raw.vehicle_model, raw.carModel ], fallback.carModel );
  const note = pickString( [ raw.notes, raw.note ], fallback.note );
  const createdAt = pickString( [ raw.created_at ], fallback.createdAt );
  const ownerId =
    pickString( [ raw.owner_id, raw.ownerId ], fallback.ownerId || '' ) || fallback.ownerId;
  const status = resolveRideStatus( raw.status, fallback.status );

  return {
    ...fallback,
    id,
    from,
    to,
    date,
    time,
    seats,
    price,
    carModel,
    note,
    createdAt,
    ownerId,
    status,
  };
}

function normalizeLocalRide ( raw: Partial<PostedRide> ): PostedRide | null {
  const id = String( raw.id ?? '' ).trim();
  const from = String( raw.from ?? '' ).trim();
  const to = String( raw.to ?? '' ).trim();
  if ( !id || !from || !to ) { return null; }

  const packageCapacity =
    raw.packageCapacity === 'large' || raw.packageCapacity === 'small'
      ? raw.packageCapacity
      : 'medium';

  return {
    id,
    from,
    to,
    date: String( raw.date ?? '' ),
    time: String( raw.time ?? '' ),
    seats: Number( raw.seats ?? 1 ) || 1,
    price: Number( raw.price ?? 0 ) || 0,
    gender: String( raw.gender ?? 'any' ),
    prayer: Boolean( raw.prayer ),
    carModel: String( raw.carModel ?? '' ),
    note: String( raw.note ?? '' ),
    acceptsPackages: Boolean( raw.acceptsPackages ),
    packageCapacity,
    packageNote: String( raw.packageNote ?? '' ),
    createdAt: String( raw.createdAt ?? new Date().toISOString() ),
    ownerId: String( raw.ownerId ?? '' ).trim() || undefined,
    status: resolveRideStatus( raw.status, 'active' ),
  };
}

function normalizeServerPackage (
  raw: Record<string, unknown>,
  fallback: PackageRequest,
): PackageRequest {
  const matchedRideId =
    pickString( [ raw.trip_id, raw.matchedRideId, fallback.matchedRideId ] ) || undefined;
  const status = normalizeStatus( raw.status, matchedRideId );
  const handoffCode =
    pickString( [ raw.handoff_code, raw.handoffCode, fallback.handoffCode ] ).toUpperCase() ||
    generateHandoffCode();
  const verification = resolvePackageVerification( raw, fallback.verification );
  const timeline = buildTimeline( status, matchedRideId, verification );

  return {
    ...fallback,
    id: pickString( [ raw.package_id, raw.id ], String( fallback.id ) ),
    backendPackageId:
      pickString( [ raw.package_id, raw.id ] ) || fallback.backendPackageId || undefined,
    trackingId: pickString( [
      raw.tracking_code,
      raw.tracking_number,
      raw.trackingId,
      fallback.trackingId,
    ] ).toUpperCase(),
    handoffCode,
    from: pickString( [ raw.from ], fallback.from ),
    to: pickString( [ raw.to ], fallback.to ),
    weight: sanitizeWeight( pickString( [ raw.weight ], fallback.weight ) ),
    note: pickString( [ raw.description, raw.note ], fallback.note ),
    packageType: raw.packageType === 'return' ? 'return' : fallback.packageType,
    recipientName:
      pickString( [ raw.recipient_name, raw.recipientName, fallback.recipientName ] ) ||
      undefined,
    recipientPhone: sanitizePhone(
      pickString( [ raw.recipient_phone, raw.recipientPhone, fallback.recipientPhone ] ),
    ),
    matchedRideId,
    matchedDriver:
      pickString( [ raw.driver_name, raw.matchedDriver, fallback.matchedDriver ] ) ||
      fallback.matchedDriver,
    status,
    createdAt: pickString( [ raw.created_at ], fallback.createdAt ),
    verification,
    timeline,
  };
}

function normalizeLocalPackage ( raw: Partial<PackageRequest> ): PackageRequest | null {
  const trackingId = String( raw.trackingId ?? '' )
    .trim()
    .toUpperCase();
  const from = String( raw.from ?? '' ).trim();
  const to = String( raw.to ?? '' ).trim();
  if ( !trackingId || !from || !to ) { return null; }

  const matchedRideId = String( raw.matchedRideId ?? '' ).trim() || undefined;
  const status = normalizeStatus( raw.status, matchedRideId );
  const handoffCode =
    String( raw.handoffCode ?? '' )
      .trim()
      .toUpperCase() || generateHandoffCode();

  const verification: PackageVerification = {
    senderCodeSharedAt: String( raw.verification?.senderCodeSharedAt ?? '' ).trim() || undefined,
    riderPickupConfirmedAt:
      String( raw.verification?.riderPickupConfirmedAt ?? '' ).trim() || undefined,
    receiverDeliveryConfirmedAt:
      String( raw.verification?.receiverDeliveryConfirmedAt ?? '' ).trim() || undefined,
  };

  const timeline =
    Array.isArray( raw.timeline ) && raw.timeline.length > 0
      ? raw.timeline.map( step => ( {
        label: String( step.label ?? '' ),
        complete: Boolean( step.complete ),
      } ) )
      : buildTimeline( status, matchedRideId, verification );

  return {
    id: String( raw.id ?? makeId( 'pkg' ) ),
    trackingId,
    handoffCode,
    from,
    to,
    weight: sanitizeWeight( String( raw.weight ?? '<1 kg' ) ),
    note: String( raw.note ?? '' ).trim(),
    packageType: raw.packageType === 'return' ? 'return' : 'delivery',
    recipientName: String( raw.recipientName ?? '' ).trim() || undefined,
    recipientPhone: sanitizePhone( String( raw.recipientPhone ?? '' ) ),
    matchedRideId,
    matchedDriver: String( raw.matchedDriver ?? '' ).trim() || undefined,
    status,
    createdAt: String( raw.createdAt ?? new Date().toISOString() ),
    verification,
    timeline,
  };
}

function mergePackages ( ...lists: PackageRequest[][] ): PackageRequest[] {
  const merged = new Map<string, PackageRequest>();

  for ( const list of lists ) {
    for ( const item of list ) {
      const normalized = normalizeLocalPackage( item );
      if ( !normalized ) { continue; }
      merged.set( normalized.trackingId, normalized );
    }
  }

  return sortByCreatedAtDesc( Array.from( merged.values() ) ).slice( 0, PACKAGE_LIMIT );
}

function mergeRides ( ...lists: PostedRide[][] ): PostedRide[] {
  const merged = new Map<string, PostedRide>();

  for ( const list of lists ) {
    for ( const item of list ) {
      const normalized = normalizeLocalRide( item );
      if ( !normalized ) { continue; }
      merged.set( normalized.id, normalized );
    }
  }

  return sortByCreatedAtDesc( Array.from( merged.values() ) ).slice( 0, RIDE_LIMIT );
}

function savePackages ( ...lists: PackageRequest[][] ): PackageRequest[] {
  const packages = mergePackages( ...lists );
  writeList( PACKAGES_KEY, packages );
  return packages;
}

function saveRides ( ...lists: PostedRide[][] ): PostedRide[] {
  const rides = mergeRides( ...lists );
  writeList( RIDES_KEY, rides );
  return rides;
}

const CAPACITY_RANK: Record<PostedRide['packageCapacity'], number> = {
  small: 1,
  medium: 5,
  large: 10,
};

/**
 * A ride can carry a package only when it accepts packages, runs the exact
 * requested corridor, and has room for the requested weight. Shared by the
 * auto-matcher and by `canAttachPackageToRide` so the UI can pre-check the
 * rider's own selection with the same rules the service applies.
 */
export function rideCanCarryPackage (
  ride: PostedRide,
  input: { from: string; to: string; weight: string },
): boolean {
  return (
    ride.acceptsPackages &&
    ride.from === input.from &&
    ride.to === input.to &&
    CAPACITY_RANK[ ride.packageCapacity ] >= parseWeight( input.weight )
  );
}

/**
 * Resolve an explicitly chosen ride. Returns null when the ride is unknown or
 * cannot carry the package, so callers can fall back to auto-matching (or
 * report honestly) instead of attaching the parcel to a ride nobody picked.
 */
export function findRequestedRide (
  rides: PostedRide[],
  rideId: string,
  input: { from: string; to: string; weight: string },
): PostedRide | undefined {
  const normalized = rideId.trim();
  if ( !normalized ) { return undefined; }
  const ride = rides.find( candidate => candidate.id === normalized );
  return ride && rideCanCarryPackage( ride, input ) ? ride : undefined;
}

export function getConnectedRides (): PostedRide[] {
  const rides = mergeRides( readList<PostedRide>( RIDES_KEY ) );
  writeList( RIDES_KEY, rides );
  return rides;
}

export async function createConnectedRide (
  input: Omit<PostedRide, 'id' | 'createdAt'>,
): Promise<PostedRide> {
  const ride: PostedRide = {
    ...input,
    id: makeId( 'ride' ),
    createdAt: new Date().toISOString(),
    status: input.status ?? 'active',
  };

  try {
    const server = await tripsAPI.createTrip( {
      from: input.from,
      to: input.to,
      date: input.date,
      time: input.time,
      seats: input.seats,
      price: input.price,
      gender: input.gender,
      prayer: input.prayer,
      carModel: input.carModel,
      note: input.note,
      acceptsPackages: input.acceptsPackages,
      packageCapacity: input.packageCapacity,
      packageNote: input.packageNote,
    } );

    const created = normalizeServerRide( server as unknown as Record<string, unknown>, ride );
    saveRides( [ created ], getConnectedRides() );
    void trackGrowthEvent( {
      userId: input.ownerId,
      eventName: 'ride_offer_created',
      funnelStage: 'selected',
      serviceType: 'ride',
      from: created.from,
      to: created.to,
      valueJod: created.price,
      metadata: { seats: created.seats, acceptsPackages: created.acceptsPackages },
    } );
    return created;
  } catch ( error ) {
    // A real backend is configured and this is a real user session: surface the
    // failure so the driver knows the ride was NOT published.
    if ( supabase && !isLocalOnlySession() ) {
      throw error instanceof Error ? error : new Error( 'Ride could not be published.' );
    }
    // No backend, or a local/E2E demo session that has no real Supabase token —
    // persist locally so the core offer-ride workflow still completes.
    saveRides( [ ride ], getConnectedRides() );
    void trackGrowthEvent( {
      userId: input.ownerId,
      eventName: 'ride_offer_created',
      funnelStage: 'selected',
      serviceType: 'ride',
      from: ride.from,
      to: ride.to,
      valueJod: ride.price,
      metadata: {
        seats: ride.seats,
        acceptsPackages: ride.acceptsPackages,
        source: 'local',
      },
    } );
    return ride;
  }
}

export function updateConnectedRide (
  rideId: string,
  updates: Partial<Pick<PostedRide, 'seats' | 'status' | 'note' | 'date' | 'time'>>,
): PostedRide | null {
  const rides = getConnectedRides();
  const target = rides.find( ride => ride.id === rideId );
  if ( !target ) { return null; }

  const updated: PostedRide = {
    ...target,
    ...updates,
    seats: typeof updates.seats === 'number' ? Math.max( 0, updates.seats ) : target.seats,
  };

  saveRides( rides.map( ride => ( ride.id === rideId ? updated : ride ) ) );
  return updated;
}

export function getConnectedPackages (): PackageRequest[] {
  const packages = mergePackages( readList<PackageRequest>( PACKAGES_KEY ) );
  writeList( PACKAGES_KEY, packages );
  return packages;
}

function buildServerPackagePayload (
  pkg: PackageRequest,
  rideId?: string,
  options?: { size?: 'small' | 'medium' | 'large' | 'xlarge'; fragile?: boolean; declaredValue?: number },
) {
  return {
    origin_name: pkg.from,
    destination_name: pkg.to,
    receiver_name: pkg.recipientName ?? '',
    receiver_phone: pkg.recipientPhone ?? '',
    weight: parseWeight( pkg.weight ),
    description: pkg.note,
    ...( options?.size ? { size: options.size } : {} ),
    ...( options?.fragile !== undefined ? { fragile: options.fragile } : {} ),
    ...( options?.declaredValue !== undefined ? { declared_value: options.declaredValue } : {} ),
    ...( pkg.recipientName ? { recipientName: pkg.recipientName } : {} ),
    ...( pkg.recipientPhone ? { recipientPhone: pkg.recipientPhone } : {} ),
    ...( pkg.packageType === 'return' ? { packageType: pkg.packageType, package_type: pkg.packageType } : {} ),
    ...( rideId ? { trip_id: rideId } : {} ),
  };
}

export async function createConnectedPackage ( input: {
  from: string;
  to: string;
  weight: string;
  note: string;
  packageType?: 'delivery' | 'return';
  recipientName?: string;
  recipientPhone?: string;
  size?: 'small' | 'medium' | 'large' | 'xlarge';
  fragile?: boolean;
  declaredValue?: number;
  rideId?: string;
} ): Promise<PackageRequest> {
  const from = input.from.trim();
  const to = input.to.trim();

  if ( !from || !to ) {
    throw new Error( 'Sender and receiver cities are required.' );
  }

  if ( from === to ) {
    throw new Error( 'Sender and receiver cities must be different.' );
  }

  const trackingId = `PKG-${ crypto.randomUUID().replace( /-/g, '' ).slice( 0, 8 ).toUpperCase() }`;

  const pkg: PackageRequest = {
    id: makeId( 'pkg' ),
    trackingId,
    handoffCode: generateHandoffCode(),
    from,
    to,
    weight: sanitizeWeight( input.weight ),
    note: input.note.trim(),
    packageType: input.packageType ?? 'delivery',
    recipientName: input.recipientName?.trim() || undefined,
    recipientPhone: sanitizePhone( input.recipientPhone ),
    matchedRideId: undefined,
    matchedDriver: undefined,
    status: 'searching',
    createdAt: new Date().toISOString(),
    verification: {},
    timeline: buildTimeline( 'searching', undefined, {} ),
  };

  const requestedRideId = input.rideId?.trim() || undefined;
  const matchInput = { from, to, weight: input.weight };
  const requestedRide = requestedRideId
    ? findRequestedRide( getConnectedRides(), requestedRideId, matchInput )
    : undefined;

  /**
   * The edge `/packages` POST only auto-assigns a trip; it ignores an explicit
   * trip choice. When it left the parcel unassigned we attach the ride the user
   * actually picked. When the edge assigned a *different* ride we keep the
   * server's answer — that parcel really is on that trip — and callers compare
   * `matchedRideId` against what they asked for to report the difference.
   */
  const applyRequestedRide = ( created: PackageRequest ): PackageRequest => {
    if ( !requestedRide || created.matchedRideId ) { return created; }
    const status: PackageStatus = created.status === 'searching' ? 'matched' : created.status;
    return {
      ...created,
      matchedRideId: requestedRide.id,
      matchedDriver: pickDriverName( requestedRide.carModel ),
      status,
      timeline: buildTimeline( status, requestedRide.id, created.verification ),
    };
  };

  /**
   * Seeded demo / E2E sessions have no access token, so the edge can only
   * answer "Session expired". Mirror `createConnectedRide`: persist locally so
   * the workflow still completes. Real signed-in users never reach this path.
   */
  const saveLocalOnlyPackage = (): PackageRequest => {
    const localRide =
      requestedRide ?? getConnectedRides().find( ride => rideCanCarryPackage( ride, matchInput ) );
    const status: PackageStatus = localRide ? 'matched' : 'searching';
    const created: PackageRequest = {
      ...pkg,
      matchedRideId: localRide?.id,
      matchedDriver: localRide ? pickDriverName( localRide.carModel ) : undefined,
      status,
      timeline: buildTimeline( status, localRide?.id, pkg.verification ),
    };
    savePackages( [ created ], getConnectedPackages() );
    void trackGrowthEvent( {
      eventName: 'package_request_created',
      funnelStage: created.matchedRideId ? 'selected' : 'searched',
      serviceType: 'package',
      from: created.from,
      to: created.to,
      valueJod: 5,
      metadata: {
        trackingId: created.trackingId,
        packageType: created.packageType,
        source: 'local',
      },
    } );
    return created;
  };

  try {
    if ( isLocalOnlySession() ) {
      return saveLocalOnlyPackage();
    }

    const { token, userId } = await getAuthDetails();

    if ( API_URL ) {
      const response = await fetchWithRetry( `${ API_URL }/packages`, {
        method: 'POST',
        // createEdgeHeaders adds the apikey, Bearer token and CSRF header the
        // edge gateway expects on every mutating request.
        headers: createEdgeHeaders( { 'Content-Type': 'application/json' }, token, true ),
        body: JSON.stringify(
          buildServerPackagePayload( pkg, requestedRide?.id, {
            size: input.size,
            fragile: input.fragile,
            declaredValue: input.declaredValue,
          } ),
        ),
      } );

      if ( response.ok ) {
        const server = await response.json();
        const created = applyRequestedRide(
          normalizeServerPackage( server.package as Record<string, unknown>, pkg ),
        );
        // The edge returns the single-use verification codes at the top level
        // of the creation response (never again). Persist them into the local
        // package record so the sender can share them with the driver/receiver.
        // The edge names these fields pickup_verification_code /
        // delivery_verification_code. The client used to read pickup_code /
        // delivery_code, so the codes were silently dropped. Both spellings are
        // accepted so older deployments keep working.
        const readCode = ( ...candidates: unknown[] ): string | undefined => {
          for ( const candidate of candidates ) {
            if ( typeof candidate === 'string' && candidate.trim() ) { return candidate.trim(); }
          }
          return undefined;
        };
        const pickupCode = readCode( server.pickup_verification_code, server.pickup_code );
        const deliveryCode = readCode( server.delivery_verification_code, server.delivery_code );
        const createdWithCodes: PackageRequest = { ...created, pickupCode, deliveryCode };
        savePackages( [ createdWithCodes ], getConnectedPackages() );
        void trackGrowthEvent( {
          userId,
          eventName: 'package_request_created',
          funnelStage: createdWithCodes.matchedRideId ? 'selected' : 'searched',
          serviceType: 'package',
          from: createdWithCodes.from,
          to: createdWithCodes.to,
          valueJod: 5,
          metadata: {
            trackingId: createdWithCodes.trackingId,
            packageType: createdWithCodes.packageType,
          },
        } );
        return createdWithCodes;
      } else {
        // Surface the server's error message so callers get a meaningful reason
        // instead of the generic fallback throw below.
        let serverMessage = `Server responded with ${ response.status }`;
        try {
          const errBody = await response.json() as Record<string, unknown>;
          if ( typeof errBody.error === 'string' ) { serverMessage = errBody.error; }
        } catch { /* ignore parse errors */ }
        throw new PackageServerError( serverMessage, response.status );
      }
    } else {
      const createdDirect = await createDirectPackage( {
        userId,
        trackingNumber: pkg.trackingId,
        from: pkg.from,
        to: pkg.to,
        weightKg: parseWeight( pkg.weight ),
        description: pkg.note,
        recipientName: pkg.recipientName,
        recipientPhone: pkg.recipientPhone,
      } );

      const created = applyRequestedRide(
        normalizeServerPackage( createdDirect as Record<string, unknown>, {
          ...pkg,
          from: String( createdDirect.origin_name ?? pkg.from ),
          to: String( createdDirect.destination_name ?? pkg.to ),
          weight: sanitizeWeight( String( createdDirect.weight_kg ?? pkg.weight ) ),
        } ),
      );
      savePackages( [ created ], getConnectedPackages() );
      void trackGrowthEvent( {
        userId,
        eventName: 'package_request_created',
        funnelStage: created.matchedRideId ? 'selected' : 'searched',
        serviceType: 'package',
        from: created.from,
        to: created.to,
        valueJod: 5,
        metadata: {
          trackingId: created.trackingId,
          packageType: created.packageType,
        },
      } );
      return created;
    }
  } catch (error) {
    if ( import.meta.env.DEV ) {
      console.error( '[Wasel] createConnectedPackage failed', error );
    }
    throw new Error( describePackageSubmitError( error ), { cause: error } );
  }

  throw new Error('Package request could not be submitted. Please try again.');
}

async function buildTrackedPackageHeaders (): Promise<Headers> {
  const { token } = await getAuthDetails();
  // No CSRF token: this is a read-only GET, and the edge only demands the
  // CSRF header on mutating requests.
  return createEdgeHeaders({ 'Content-Type': 'application/json' }, token, false);
}

async function fetchRemotePackageRecord (
  normalizedTrackingId: string,
): Promise<Record<string, unknown> | null> {
  if ( API_URL ) {
    // The edge requires apikey + a Bearer session token on this route and
    // rejects unauthenticated calls before the handler runs, so a bare fetch
    // with only Content-Type could only ever come back 401.
    const response = await fetchWithRetry(
      `${ API_URL }/packages/track/${ encodeURIComponent( normalizedTrackingId ) }`,
      {
        headers: await buildTrackedPackageHeaders(),
      },
    );
    if ( !response.ok ) { return null; }
    return ( await response.json() ) as Record<string, unknown>;
  }

  const direct = await getDirectPackageByTrackingId( normalizedTrackingId );
  if ( !direct ) { return null; }
  return {
    ...direct,
    id: direct.id,
    tracking_code: direct.tracking_number,
    from: direct.origin_name ?? direct.origin_location,
    to: direct.destination_name ?? direct.destination_location,
    weight: direct.weight_kg,
    description: direct.description,
    recipient_name: direct.receiver_name,
    recipient_phone: direct.receiver_phone,
  };
}

function buildFallbackPackage (
  server: Record<string, unknown>,
  trackingId: string,
): PackageRequest {
  const tripId = String( server.trip_id ?? '' ).trim() || undefined;
  const status = normalizeStatus( server.status, tripId );

  return {
    id: String( server.id ?? makeId( 'pkg' ) ),
    backendPackageId: String( server.package_id ?? server.id ?? '' ).trim() || undefined,
    trackingId,
    handoffCode: generateHandoffCode(),
    from: String( server.from ?? '' ),
    to: String( server.to ?? '' ),
    weight: sanitizeWeight( String( server.weight ?? '<1 kg' ) ),
    note: String( server.description ?? '' ),
    packageType: 'delivery',
    recipientName: String( server.recipient_name ?? '' ).trim() || undefined,
    recipientPhone: sanitizePhone( String( server.recipient_phone ?? '' ) ),
    matchedRideId: tripId,
    matchedDriver: String( server.driver_name ?? '' ).trim() || undefined,
    status,
    createdAt: String( server.created_at ?? new Date().toISOString() ),
    verification: {},
    timeline: buildTimeline( status, tripId, {} ),
  };
}

export async function getPackageByTrackingId ( trackingId: string ): Promise<PackageRequest | null> {
  const normalizedTrackingId = trackingId.trim().toUpperCase();
  if ( !normalizedTrackingId ) { return null; }

  const local =
    getConnectedPackages().find( item => item.trackingId === normalizedTrackingId ) ?? null;
  if ( local ) { return local; }

  try {
    const server = await fetchRemotePackageRecord( normalizedTrackingId );
    if ( !server ) { return null; }

    const fallback = buildFallbackPackage( server, normalizedTrackingId );
    const normalizedPkg = normalizeServerPackage( server, fallback );
    savePackages( [ normalizedPkg ], getConnectedPackages() );
    return normalizedPkg;
  } catch {
    return null;
  }
}

export function getConnectedStats () {
  const rides = getConnectedRides();
  const packages = getConnectedPackages();
  const packageEnabledRides = rides.filter( ride => ride.acceptsPackages ).length;

  return {
    ridesPosted: rides.length,
    packagesCreated: packages.length,
    packageEnabledRides,
    matchedPackages: packages.filter( pkg => Boolean( pkg.matchedRideId ) ).length,
  };
}

export type PackageVerificationAction = 'share_code' | 'confirm_pickup' | 'confirm_delivery';

export function updatePackageVerification (
  trackingId: string,
  action: PackageVerificationAction,
): PackageRequest | null {
  const normalizedTrackingId = trackingId.trim().toUpperCase();
  if ( !normalizedTrackingId ) { return null; }

  const packages = getConnectedPackages();
  const target = packages.find( item => item.trackingId === normalizedTrackingId );
  if ( !target ) { return null; }

  if ( target.backendPackageId && action !== 'share_code' ) {
    throw new Error( 'Use the Deliver tab to verify pickup or delivery with the 6-digit code.' );
  }

  const now = new Date().toISOString();
  const verification: PackageVerification = { ...target.verification };
  let status = target.status;

  if ( action === 'share_code' ) {
    verification.senderCodeSharedAt = verification.senderCodeSharedAt ?? now;
    if ( status === 'searching' && target.matchedRideId ) { status = 'matched'; }
  }

  if ( action === 'confirm_pickup' ) {
    verification.senderCodeSharedAt = verification.senderCodeSharedAt ?? now;
    verification.riderPickupConfirmedAt = verification.riderPickupConfirmedAt ?? now;
    status = 'in_transit';
  }

  if ( action === 'confirm_delivery' ) {
    verification.senderCodeSharedAt = verification.senderCodeSharedAt ?? now;
    verification.riderPickupConfirmedAt = verification.riderPickupConfirmedAt ?? now;
    verification.receiverDeliveryConfirmedAt = verification.receiverDeliveryConfirmedAt ?? now;
    status = 'delivered';
  }

  const updated: PackageRequest = {
    ...target,
    status,
    verification,
    timeline: buildTimeline( status, target.matchedRideId, verification ),
  };

  savePackages( packages.map( item => ( item.trackingId === normalizedTrackingId ? updated : item ) ) );

  void updateDirectPackageStatus(
    normalizedTrackingId,
    status === 'searching' ? 'matched' : status,
  ).catch( () => { } );

  void trackGrowthEvent( {
    eventName: 'package_verification_updated',
    funnelStage:
      status === 'delivered' ? 'completed' : status === 'in_transit' ? 'booked' : 'selected',
    serviceType: 'package',
    from: updated.from,
    to: updated.to,
    metadata: {
      trackingId: updated.trackingId,
      action,
      status,
    },
  } );

  return updated;
}

/* ───────────────────────────────────────────────────────────────────────────
 * Carrier handoff: server-verified code entry.
 *
 * The sender's 6-digit pickup / delivery codes are hashed on the server.
 * Only the assigned carrier can verify them; a successful verify-delivery
 * releases escrow and credits the carrier wallet server-side
 * (app_confirm_package_delivery). These functions call those endpoints and
 * mirror the returned row into the local record.
 * ─────────────────────────────────────────────────────────────────────────── */

export interface CarrierPackage {
  backendPackageId: string;
  trackingId: string;
  from: string;
  to: string;
  receiverName: string;
  receiverPhone: string;
  status: PackageStatus;
  pickupVerified: boolean;
  deliveryVerified: boolean;
  feeJod: number;
  createdAt: string;
}

function mapCarrierRow ( row: Record<string, unknown> ): CarrierPackage {
  const matchedRideId = pickString( [ row.trip_id ] ) || undefined;
  return {
    backendPackageId: pickString( [ row.package_id, row.id ] ),
    trackingId: pickString( [ row.tracking_number, row.tracking_code ] ).toUpperCase(),
    from: pickString( [ row.origin_name, row.origin_location ] ),
    to: pickString( [ row.destination_name, row.destination_location ] ),
    receiverName: pickString( [ row.receiver_name, row.recipient_name ] ),
    receiverPhone: pickString( [ row.receiver_phone, row.recipient_phone ] ),
    status: normalizeStatus( row.status, matchedRideId ),
    pickupVerified: Boolean( row.pickup_verified ),
    deliveryVerified: Boolean( row.delivery_verified ),
    feeJod: pickNumber( [ row.delivery_fee, row.fee_amount ] ),
    createdAt: pickString( [ row.created_at ] ) || new Date().toISOString(),
  };
}

export async function getSenderPackages (): Promise<PackageRequest[]> {
  const local = getConnectedPackages();
  try {
    if ( isLocalOnlySession() ) { return local; }
    const { userId } = await getAuthDetails();
    if ( !API_URL || !userId ) { return local; }

    const response = await fetchWithRetry(
      `${ API_URL }/packages/sender/${ encodeURIComponent( userId ) }`,
      { headers: await buildTrackedPackageHeaders() },
    );
    if ( !response.ok ) { return local; }
    const rows = ( await response.json() ) as unknown;
    if ( !Array.isArray( rows ) ) { return local; }

    const localByTracking = new Map( local.map( item => [ item.trackingId, item ] ) );
    const remote = rows.map( row => {
      const record = row as Record<string, unknown>;
      const trackingId = pickString( [ record.tracking_number, record.tracking_code ] ).toUpperCase();
      const cached = localByTracking.get( trackingId );
      const fallback = cached ?? buildFallbackPackage( record, trackingId );
      const normalized = normalizeServerPackage( record, fallback );
      return {
        ...normalized,
        pickupCode: cached?.pickupCode,
        deliveryCode: cached?.deliveryCode,
      };
    } );

    savePackages( remote, local );
    return getConnectedPackages();
  } catch {
    return local;
  }
}

export async function cancelConnectedPackage ( pkg: PackageRequest ): Promise<PackageRequest> {
  if ( pkg.status === 'in_transit' || pkg.status === 'delivered' || pkg.status === 'cancelled' ) {
    throw new Error( 'This package can no longer be cancelled.' );
  }

  if ( pkg.backendPackageId && !isLocalOnlySession() && API_URL ) {
    const { token } = await getAuthDetails();
    if ( !token ) {
      throw new Error( 'You must be signed in to cancel a package.' );
    }
    const response = await fetchWithRetry(
      `${ API_URL }/packages/${ encodeURIComponent( pkg.backendPackageId ) }/cancel`,
      {
        method: 'POST',
        headers: createEdgeHeaders( { 'Content-Type': 'application/json' }, token, true ),
      },
    );
    if ( !response.ok ) {
      let message = `Could not cancel package (${ response.status }).`;
      try {
        const errBody = ( await response.json() ) as { error?: string };
        if ( errBody.error ) { message = errBody.error; }
      } catch { /* ignore */ }
      throw new Error( message );
    }
  }

  const cancelled: PackageRequest = {
    ...pkg,
    status: 'cancelled',
  };
  savePackages( [ cancelled ], getConnectedPackages() );
  return cancelled;
}

export async function disputeConnectedPackage (
  pkg: PackageRequest,
  reason: string,
): Promise<PackageRequest> {
  const trimmed = reason.trim();
  if ( trimmed.length < 5 ) {
    throw new Error( 'Please provide a brief dispute reason (at least 5 characters).' );
  }
  if ( pkg.backendPackageId && !isLocalOnlySession() && API_URL ) {
    const { token } = await getAuthDetails();
    if ( !token ) {
      throw new Error( 'You must be signed in to open a dispute.' );
    }
    const response = await fetchWithRetry(
      `${ API_URL }/packages/${ encodeURIComponent( pkg.backendPackageId ) }/dispute`,
      {
        method: 'POST',
        headers: createEdgeHeaders( { 'Content-Type': 'application/json' }, token, true ),
        body: JSON.stringify( { reason: trimmed } ),
      },
    );
    if ( !response.ok ) {
      let message = `Could not open dispute (${ response.status }).`;
      try {
        const errBody = ( await response.json() ) as { error?: string };
        if ( errBody.error ) { message = errBody.error; }
      } catch { /* ignore */ }
      throw new Error( message );
    }
  }
  const disputed: PackageRequest = {
    ...pkg,
    status: 'disputed',
  };
  savePackages( [ disputed ], getConnectedPackages() );
  return disputed;
}

/** Packages assigned to the signed-in user as carrier. Empty for non-drivers. */
export async function getCarrierPackages (): Promise<CarrierPackage[]> {
  try {
    if ( isLocalOnlySession() ) { return []; }
    const { userId } = await getAuthDetails();
    if ( !API_URL || !userId ) { return []; }

    const response = await fetchWithRetry(
      `${ API_URL }/packages/carrier/${ encodeURIComponent( userId ) }`,
      { headers: await buildTrackedPackageHeaders() },
    );
    if ( !response.ok ) { return []; }
    const rows = ( await response.json() ) as unknown;
    if ( !Array.isArray( rows ) ) { return []; }
    return rows.map( row => mapCarrierRow( row as Record<string, unknown> ) );
  } catch {
    return [];
  }
}

async function postPackageVerification (
  backendPackageId: string,
  action: 'verify-pickup' | 'verify-delivery',
  code: string,
  photo?: string,
): Promise<Record<string, unknown>> {
  const { token } = await getAuthDetails();
  if ( !API_URL || !token ) {
    throw new Error( 'You must be signed in to verify a handoff code.' );
  }

  const trimmedPhoto = photo?.trim();
  const response = await fetchWithRetry(
    `${ API_URL }/packages/${ encodeURIComponent( backendPackageId ) }/${ action }`,
    {
      method: 'POST',
      headers: createEdgeHeaders( { 'Content-Type': 'application/json' }, token, true ),
      body: JSON.stringify( {
        code,
        ...( trimmedPhoto ? { photo: trimmedPhoto } : {} ),
      } ),
    },
  );

  if ( !response.ok ) {
    let message: string;
    try {
      const body = ( await response.json() ) as { error?: string };
      message = String( body.error ?? '' );
    } catch {
      message = '';
    }
    throw new Error( message || `Handoff verification failed (${ response.status }).` );
  }

  return ( await response.json() ) as Record<string, unknown>;
}

/** Carrier enters the sender's 6-digit pickup code at handoff. */
export async function verifyPackagePickupCode (
  pkg: PackageRequest,
  code: string,
  photo?: string,
): Promise<PackageRequest | null> {
  const backendPackageId = pkg.backendPackageId;
  if ( !backendPackageId ) {
    throw new Error( 'This package has no server record to verify against.' );
  }
  const trimmed = code.replace( /\D/g, '' );
  if ( trimmed.length !== 6 ) {
    throw new Error( 'The pickup code is 6 digits.' );
  }

  const result = await postPackageVerification( backendPackageId, 'verify-pickup', trimmed, photo );
  const serverRow = ( result.package ?? result ) as Record<string, unknown>;
  const verification: PackageVerification = {
    ...pkg.verification,
    senderCodeSharedAt: pkg.verification.senderCodeSharedAt ?? new Date().toISOString(),
    riderPickupConfirmedAt:
      pickString( [ serverRow.pickup_verified_at ] ) || new Date().toISOString(),
  };
  const updated: PackageRequest = {
    ...pkg,
    status: 'in_transit',
    verification,
    timeline: buildTimeline( 'in_transit', pkg.matchedRideId, verification ),
  };
  savePackages( [ updated ], getConnectedPackages() );
  return updated;
}

/** Carrier enters the receiver's 6-digit delivery code at drop-off. */
export async function verifyPackageDeliveryCode (
  pkg: PackageRequest,
  code: string,
  photo?: string,
): Promise<PackageRequest | null> {
  const backendPackageId = pkg.backendPackageId;
  if ( !backendPackageId ) {
    throw new Error( 'This package has no server record to verify against.' );
  }
  const trimmed = code.replace( /\D/g, '' );
  if ( trimmed.length !== 6 ) {
    throw new Error( 'The delivery code is 6 digits.' );
  }

  const result = await postPackageVerification( backendPackageId, 'verify-delivery', trimmed, photo );
  const serverRow = ( result.package ?? result ) as Record<string, unknown>;
  const verification: PackageVerification = {
    ...pkg.verification,
    senderCodeSharedAt: pkg.verification.senderCodeSharedAt ?? new Date().toISOString(),
    riderPickupConfirmedAt:
      pkg.verification.riderPickupConfirmedAt ?? new Date().toISOString(),
    receiverDeliveryConfirmedAt:
      pickString( [ serverRow.delivery_verified_at, serverRow.delivered_at ] ) ||
      new Date().toISOString(),
  };
  const updated: PackageRequest = {
    ...pkg,
    status: 'delivered',
    verification,
    timeline: buildTimeline( 'delivered', pkg.matchedRideId, verification ),
  };
  savePackages( [ updated ], getConnectedPackages() );
  return updated;
}

/** Bridge a carrier row to a local PackageRequest so the track view can
 *  display it. Does not persist: the carrier is not the sender. */
export function carrierRowToLocalRequest ( row: CarrierPackage ): PackageRequest {
  return {
    id: row.backendPackageId,
    backendPackageId: row.backendPackageId,
    trackingId: row.trackingId,
    handoffCode: '',
    from: row.from,
    to: row.to,
    weight: '<1 kg',
    note: '',
    packageType: 'delivery',
    recipientName: row.receiverName || undefined,
    recipientPhone: row.receiverPhone || undefined,
    status: row.status,
    createdAt: row.createdAt,
    verification: {
      senderCodeSharedAt: row.pickupVerified ? row.createdAt : undefined,
      riderPickupConfirmedAt: row.pickupVerified ? row.createdAt : undefined,
      receiverDeliveryConfirmedAt: row.deliveryVerified ? row.createdAt : undefined,
    },
    timeline: buildTimeline(
      row.status,
      undefined,
      {
        senderCodeSharedAt: row.pickupVerified ? row.createdAt : undefined,
        riderPickupConfirmedAt: row.pickupVerified ? row.createdAt : undefined,
        receiverDeliveryConfirmedAt: row.deliveryVerified ? row.createdAt : undefined,
      },
    ),
  };
}
