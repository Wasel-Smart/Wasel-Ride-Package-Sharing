import {
    json,
    authenticateRequest,
    consumeRateLimit,
    getDriverForUser,
    matchesAuthenticatedUser,
    mapPackageRow,
    parseEntityRoute,
} from './shared.ts';

import { hasPermission, resolveAccessRole } from '../_shared/rbac.ts';
import { toNumber } from '../_shared/pricing.ts';
import { calculatePackageCommission, calculatePackageDeliveryFee } from '../_shared/package-pricing.ts';
import { canUpdatePackageStatus } from '../_shared/package-status-policy.ts';
import { dispatchPushToUser } from '../_shared/expo-push.ts';


/** Single-use 6-digit hand-off code. Rejection sampling avoids modulo bias. */
function randomVerificationCode (): string {
  const span = 900000; // maps to 100000..999999 inclusive
  const limit = Math.floor( 0x100000000 / span ) * span;
  const buf = new Uint32Array( 1 );
  let v = 0;
  do {
    crypto.getRandomValues( buf );
    v = buf[ 0 ] ?? 0;
  } while ( v >= limit );
  return String( 100000 + ( v % span ) );
}

/**
 * SHA-256 hex digest of a plain-text code.
 * Migration 20261126020000 changed the schema to store hashes; plain-text codes
 * must NEVER be written to the DB — only the hash is stored and the plain code
 * is returned once to the caller.
 */
async function hashVerificationCode ( plain: string ): Promise<string> {
  const encoded = new TextEncoder().encode( plain );
  const digest = await crypto.subtle.digest( 'SHA-256', encoded );
  return Array.from( new Uint8Array( digest ) ).map( b => b.toString( 16 ).padStart( 2, '0' ) ).join( '' );
}

function packageServerError ( scope: string, error: unknown ): Response {
  const requestId = crypto.randomUUID();
  const detail = error && typeof error === 'object' && 'message' in error
    ? String( ( error as { message?: unknown } ).message ?? '' )
    : String( error );
  console.error( `[packages] ${ scope } failed`, { requestId, detail } );
  return json( { error: 'Something went wrong. Please try again.', code: 'internal_error', requestId }, 500 );
}

/** Constant-time string compare so a wrong code leaks no per-position timing
 * signal. Both inputs are already trimmed; the code length is fixed and not a secret. */
function constantTimeEquals ( a: string, b: string ): boolean {
  if ( a.length !== b.length ) {return false;}
  let diff = 0;
  for ( let i = 0; i < a.length; i += 1 ) {
    diff |= a.charCodeAt( i ) ^ b.charCodeAt( i );
  }
  return diff === 0;
}

export async function handlePackageRequest ( request: Request, path: string ) {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) {return auth.error;}

  if ( request.method === 'POST' && path === '/packages' ) {
    const limited = await consumeRateLimit( auth.admin, `package-create:${ auth.canonicalUser.id }`, 10, {
      windowSeconds: 3600,
      failClosed: true,
    } );
    if ( limited ) {return limited;}

    // ── Trust gate: wallet standing ──────────────────────────────────────────
    // A frozen or closed wallet means the account is under review; refuse before
    // any DB writes so no package row is left in an orphaned state.
    const { data: senderWallet, error: walletErr } = await auth.admin
      .from( 'wallets' )
      .select( 'wallet_status' )
      .eq( 'user_id', auth.canonicalUser.id )
      .maybeSingle();
    if ( walletErr ) {
      console.error( '[packages] wallet status check failed', walletErr.message );
      return json( { error: 'Unable to verify account standing. Please try again.', code: 'wallet_check_failed' }, 503 );
    }
    const walletStatus = String( senderWallet?.wallet_status ?? 'unavailable' ).toLowerCase();
    if ( walletStatus === 'frozen' ) {
      return json( { error: 'Your wallet is frozen and must be reviewed before sending packages.', code: 'wallet_frozen' }, 403 );
    }
    if ( walletStatus === 'closed' ) {
      return json( { error: 'Your wallet is closed. Restore it before sending packages.', code: 'wallet_closed' }, 403 );
    }

    // ── Trust gate: phone verification ───────────────────────────────────────
    // A verified phone number is required for package creation so every sender
    // is reachable by the carrier and the platform. Mirrors the ride-booking RPC
    // check (app_create_ride_booking) so both write paths are consistent.
    const phoneVerified = Boolean( auth.canonicalUser.phone_verified_at );
    if ( !phoneVerified ) {
      return json( { error: 'Verify your phone number before sending packages.', code: 'phone_verification_required' }, 403 );
    }

    const body = await request.json().catch( () => ( {} ) );
    const resolvedWeight = body.weight ?? body.weightKg;
    const originName = String( body.origin_name ?? body.from ?? '' ).trim();
    const destName = String( body.destination_name ?? body.to ?? '' ).trim();
    const packageFee = calculatePackageDeliveryFee( resolvedWeight, {
      originName,
      destinationName: destName,
      size: String( body.size ?? 'medium' ).trim(),
      fragile: Boolean( body.fragile ),
      declaredValue: toNumber( body.declared_value, 0 ),
    } );
    const { platformFee, driverEarning } = calculatePackageCommission( packageFee );
    const trackingNumber = `WSL-PKG-${ crypto.randomUUID().split( '-' )[ 0 ].slice( 0, 8 ).toUpperCase() }`;
    const pickupCode = randomVerificationCode();
    const deliveryCode = randomVerificationCode();

    // Store only the SHA-256 hashes. Plain codes are returned once to the caller
    // and never written to the DB (migration 20261126020000 changed the contract).
    const [ pickupHash, deliveryHash ] = await Promise.all( [
      hashVerificationCode( pickupCode ),
      hashVerificationCode( deliveryCode ),
    ] );

    // Sanitise geo inputs: reject non-finite lat/lng to prevent malformed WKT.
    const toSafeGeo = ( coords: unknown ): string | null => {
      if ( !coords || typeof coords !== 'object' ) {return null;}
      const c = coords as Record<string, unknown>;
      const lng = Number( c.lng );
      const lat = Number( c.lat );
      if ( !Number.isFinite( lat ) || !Number.isFinite( lng ) ) {return null;}
      if ( lat < -90 || lat > 90 || lng < -180 || lng > 180 ) {return null;}
      return `SRID=4326;POINT(${ lng } ${ lat })`;
    };

    const { data, error } = await auth.admin
      .from( 'packages' )
      .insert( {
        tracking_number: trackingNumber,
        qr_code: trackingNumber,
        sender_id: auth.canonicalUser.id,
        receiver_name: String( body.receiver_name ?? '' ).trim().slice( 0, 200 ),
        receiver_phone: String( body.receiver_phone ?? '' ).trim().slice( 0, 30 ),
        origin_name: String( body.origin_name ?? body.from ?? '' ).trim().slice( 0, 200 ),
        origin_location: toSafeGeo( body.origin_coords ),
        destination_name: String( body.destination_name ?? body.to ?? '' ).trim().slice( 0, 200 ),
        destination_location: toSafeGeo( body.destination_coords ),
        size: String( body.size ?? 'medium' ).trim().slice( 0, 20 ),
        weight_kg: toNumber( resolvedWeight, 0 ),
        description: String( body.description ?? body.note ?? '' ).trim().slice( 0, 500 ),
        declared_value: toNumber( body.declared_value, 0 ),
        fragile: Boolean( body.fragile ),
        delivery_fee: packageFee,
        fee_amount: packageFee,
        platform_fee: platformFee,
        driver_earning: driverEarning,
        status: 'posted',
        pickup_verification_code: pickupHash,
        delivery_verification_code: deliveryHash,
        escrow_status: 'pending',
      } )
      .select( '*' )
      .single();
    if ( error ) {return packageServerError( 'create-package', error );}

    const packageId = String( data.package_id ?? data.id ?? '' );

    // Assign only to a trip with the same origin and destination. Destination-
    // only matches can send a package along an unrelated corridor.
    const findOpenTrips = () =>
      auth.admin
        .from( 'trips' )
        .select( 'trip_id, driver_id, package_slots_remaining, trip_status, origin_city, destination_city' )
        .eq( 'allow_packages', true )
        .eq( 'trip_status', 'open' )
        .gt( 'package_slots_remaining', 0 );

    // Escape ILIKE metacharacters so user-supplied city names are matched as
    // literals and cannot be used as wildcard patterns.
    const escapeLike = ( s: string ) => s.replace( /[%_\\]/g, '\\$&' );

    type CarrierCandidate = { trip_id: string; driver_id: string; package_slots_remaining: number };
    let candidate: CarrierCandidate | null = null;
    if ( originName && destName ) {
      const { data: exact } = await findOpenTrips()
        .ilike( 'origin_city', escapeLike( originName.trim() ) )
        .ilike( 'destination_city', escapeLike( destName.trim() ) )
        .limit( 1 )
        .maybeSingle();
      candidate = ( exact as CarrierCandidate | null ) ?? null;
    }
    let assignedPackage: Record<string, unknown> | null = null;
    if ( candidate ) {
      // Optimistic-lock the slot: only decrement if no concurrent request changed
      // it between read and write. Two concurrent requests can never both claim
      // the last slot; the CHECK constraint (>= 0) is the backstop.
      const remaining = toNumber( candidate.package_slots_remaining, 0 );
      const { data: claimed, error: claimError } = await auth.admin
        .from( 'trips' )
        .update( { package_slots_remaining: Math.max( 0, remaining - 1 ) } )
        .eq( 'trip_id', candidate.trip_id )
        .eq( 'package_slots_remaining', remaining )
        .select( 'trip_id, driver_id' )
        .maybeSingle();

      if ( claimed && !claimError ) {
        const { data: assigned, error: assignError } = await auth.admin
          .from( 'packages' )
          .update( {
            trip_id: claimed.trip_id,
            carrier_id: claimed.driver_id,
            status: 'assigned',
          } )
          .eq( 'package_id', packageId )
          .eq( 'status', 'posted' )
          .is( 'trip_id', null )
          .select( '*' )
          .maybeSingle();

        if ( assignError || !assigned ) {
          await auth.admin.from( 'trips' )
            .update( { package_slots_remaining: remaining } )
            .eq( 'trip_id', claimed.trip_id )
            .eq( 'package_slots_remaining', remaining - 1 );
        } else {
          assignedPackage = assigned as Record<string, unknown>;
          await auth.admin.from( 'package_events' ).insert( {
            package_id: packageId,
            event_type: 'assignment',
            event_status: 'assigned',
            notes: JSON.stringify( { trip_id: claimed.trip_id, driver_id: claimed.driver_id } ),
          } );
        }
      }
      // If `claimed` is null the slot was taken by a concurrent request; the
      // package stays 'posted' and the matching worker retries — never assigned
      // to a trip with no free slot.
    }

    // Return the single-use hand-off codes once, at creation, so the sender can
    // share the delivery code with the receiver out of band. They are never sent
    // again — list/get responses strip them (see mapPackageRow) so the carrier
    // cannot read the delivery code and fake a hand-off.
    return json( {
      package: mapPackageRow( assignedPackage ?? data ),
      pickup_verification_code: pickupCode,
      delivery_verification_code: deliveryCode,
    } );
  }

  if ( request.method === 'GET' && path.startsWith( '/packages/carrier/' ) ) {
    const requestedId = decodeURIComponent( path.split( '/packages/carrier/' )[ 1 ]?.split( '/' )[ 0 ] ?? '' );
    if ( !requestedId ) {return json( { error: 'Driver or user ID required' }, 400 );}
    const driver = await getDriverForUser( auth.admin, auth.canonicalUser.id );
    const isStaff = hasPermission( resolveAccessRole( auth.canonicalUser.role ), 'packages:assign' );
    const isCallerDriver = Boolean( driver?.driver_id ) && driver.driver_id === requestedId;
    if ( !matchesAuthenticatedUser( auth, requestedId ) && !isCallerDriver && !isStaff ) {
      return json( { error: 'Not authorized to view these carrier packages.' }, 403 );
    }
    const carrierKeys = [ auth.canonicalUser.id, driver?.driver_id ].filter( Boolean ) as string[];
    const { data, error } = await auth.admin
      .from( 'packages' )
      .select( '*' )
      .in( 'carrier_id', carrierKeys.length > 0 ? carrierKeys : [ requestedId ] )
      .order( 'created_at', { ascending: false } );
    if ( error ) {return packageServerError( 'list-carrier-packages', error );}
    return json( ( Array.isArray( data ) ? data : [] ).map( mapPackageRow ) );
  }

  const packageRoute = parseEntityRoute( path, 'packages' );
  if ( request.method === 'GET' && packageRoute?.id ) {
    const { data, error } = await auth.admin
      .from( 'packages' )
      .select( '*' )
      .eq( 'package_id', packageRoute.id )
      .maybeSingle();
    if ( error ) {return packageServerError( 'get-package', error );}
    if ( !data ) {return json( { error: 'Package not found' }, 404 );}
    const driver = await getDriverForUser( auth.admin, auth.canonicalUser.id );
    const isOwner =
      data.sender_id === auth.canonicalUser.id ||
      data.carrier_id === auth.canonicalUser.id ||
      ( Boolean( driver?.driver_id ) && data.carrier_id === driver.driver_id );
    const isStaff = hasPermission( resolveAccessRole( auth.canonicalUser.role ), 'packages:read' );
    if ( !isOwner && !isStaff ) {
      return json( { error: 'Not authorized to view this package.' }, 403 );
    }
    return json( mapPackageRow( data ) );
  }

  if ( request.method === 'GET' && path.startsWith( '/packages/sender/' ) ) {
    const userId = path.split( '/packages/sender/' )[ 1 ]?.split( '/' )[ 0 ];
    if ( !userId ) {return json( { error: 'User ID required' }, 400 );}
    // IDOR guard: only the sender themselves (or admin) may list their packages.
    if ( !matchesAuthenticatedUser( auth, userId ) && !hasPermission( resolveAccessRole( auth.canonicalUser.role ), 'packages:assign' ) ) {
      return json( { error: 'Not authorized to view these packages.' }, 403 );
    }
    const { data, error } = await auth.admin
      .from( 'packages' )
      .select( '*' )
      .eq( 'sender_id', userId )
      .order( 'created_at', { ascending: false } );
    if ( error ) {return packageServerError( 'list-sender-packages', error );}
    return json( ( Array.isArray( data ) ? data : [] ).map( mapPackageRow ) );
  }

  if ( request.method === 'POST' && packageRoute?.id && packageRoute.action === 'deliver' ) {
    const { data: pkg, error: pkgErr } = await auth.admin
      .from( 'packages' )
      .select( 'package_id, carrier_id, delivery_verification_code, delivery_verified, pickup_verified, status' )
      .eq( 'package_id', packageRoute.id )
      .maybeSingle();
    if ( pkgErr ) {return packageServerError( 'deliver-lookup', pkgErr );}
    if ( !pkg ) {return json( { error: 'Package not found' }, 404 );}
    const driver = await getDriverForUser( auth.admin, auth.canonicalUser.id );
    const isCarrier =
      pkg.carrier_id === auth.canonicalUser.id ||
      ( Boolean( driver?.driver_id ) && pkg.carrier_id === driver.driver_id );
    const isStaff = hasPermission( resolveAccessRole( auth.canonicalUser.role ), 'packages:write' );
    // Only the assigned carrier (or staff) may mark a package delivered.
    // Senders are excluded intentionally: the delivery code proves physical handoff.
    if ( !isCarrier && !isStaff ) {
      return json( { error: 'Not authorized to deliver this package.' }, 403 );
    }
    if ( pkg.delivery_verified ) {
      return json( { error: 'Delivery was already verified.' }, 409 );
    }
    if ( pkg.status !== 'in_transit' || !pkg.pickup_verified ) {
      return json( { error: 'Package pickup must be verified before delivery.' }, 409 );
    }
    const limited = await consumeRateLimit(
      auth.admin,
      `package-deliver:${ packageRoute.id }`,
      10,
      { windowSeconds: 600, failClosed: true },
    );
    if ( limited ) {return limited;}

    // Staff bypass the code check (admin override / dispute resolution).
    if ( !isStaff ) {
      const deliveryBody = await request.json().catch( () => ( {} ) );
      const submittedCode = String( deliveryBody.delivery_code ?? '' ).trim();
      if ( !submittedCode ) {
        return json( { error: 'delivery_code is required to confirm handoff.', code: 'CODE_REQUIRED' }, 400 );
      }
      const submittedHash = await hashVerificationCode( submittedCode );
      const storedHash = String( pkg.delivery_verification_code ?? '' );
      // Constant-time compare to avoid timing oracle on the hash.
      if ( !constantTimeEquals( submittedHash, storedHash ) ) {
        return json( { error: 'Delivery code is incorrect.', code: 'CODE_INVALID' }, 403 );
      }
    }

    const now = new Date().toISOString();
    const { data, error } = await auth.admin
      .from( 'packages' )
      .update( {
        status: 'delivered',
        delivery_verified: true,
        delivery_verified_at: now,
        delivered_at: now,
      } )
      .eq( 'package_id', packageRoute.id )
      .eq( 'status', 'in_transit' )
      .eq( 'pickup_verified', true )
      .eq( 'delivery_verified', false )
      .select( '*' )
      .maybeSingle();
    if ( error ) {return packageServerError( 'deliver-update', error );}
    if ( !data ) {return json( { error: 'Package changed while delivery was being confirmed.', code: 'package_status_conflict' }, 409 );}
    await auth.admin.from( 'package_events' ).insert( {
      package_id: packageRoute.id,
      event_type: 'delivery_verified',
      event_status: 'delivered',
      notes: JSON.stringify( { source: 'legacy-deliver-route' } ),
    } );
    return json( mapPackageRow( data ) );
  }

  if ( request.method === 'POST' && packageRoute?.id && packageRoute.action === 'status' ) {
    const { data: pkg, error: pkgErr } = await auth.admin
      .from( 'packages' )
      .select( 'package_id, sender_id, carrier_id, status' )
      .eq( 'package_id', packageRoute.id )
      .maybeSingle();
    if ( pkgErr ) {return packageServerError( 'status-lookup', pkgErr );}
    if ( !pkg ) {return json( { error: 'Package not found' }, 404 );}
    const driver = await getDriverForUser( auth.admin, auth.canonicalUser.id );
    const isCarrier =
      pkg.carrier_id === auth.canonicalUser.id ||
      ( Boolean( driver?.driver_id ) && pkg.carrier_id === driver.driver_id );
    const isSender = pkg.sender_id === auth.canonicalUser.id;
    const isStaff = hasPermission( resolveAccessRole( auth.canonicalUser.role ), 'packages:write' );
    const actor = isStaff ? 'staff' : isCarrier ? 'carrier' : isSender ? 'sender' : 'unrelated';
    if ( actor === 'unrelated' ) {
      return json( { error: 'Not authorized to update this package.' }, 403 );
    }
    const body = await request.json().catch( () => ( {} ) );
    const newStatus = String( body.status ?? '' ).trim();
    if ( body.carrierId ) {
      return json( { error: 'Use the trip assignment action to change a package carrier.' }, 400 );
    }
    if ( !canUpdatePackageStatus( actor, String( pkg.status ?? '' ), newStatus ) ) {
      return json( {
        error: 'This package status change is not allowed. Use the assignment or handoff verification action for those steps.',
        code: 'invalid_package_transition',
      }, 409 );
    }
    const { data, error } = await auth.admin
      .from( 'packages' )
      .update( { status: newStatus } )
      .eq( 'package_id', packageRoute.id )
      .eq( 'status', pkg.status )
      .select( '*' )
      .maybeSingle();
    if ( error ) {return packageServerError( 'status-update', error );}
    if ( !data ) {
      return json( { error: 'Package status changed. Refresh and try again.', code: 'package_status_conflict' }, 409 );
    }
    await auth.admin.from( 'package_events' ).insert( {
      package_id: packageRoute.id,
      event_type: 'status_change',
      event_status: newStatus,
      notes: JSON.stringify( { actor } ),
    } );
    // Notify sender of delivery progress (carrier and staff only change status)
    if ( isCarrier || isStaff ) {
      const statusLabels: Record<string, string> = {
        in_transit: 'الطرد في الطريق إليك',
        delivered: 'تم تسليم طردك',
        cancelled: 'تم إلغاء الطرد',
        returned: 'تم إرجاع الطرد',
      };
      const label = statusLabels[ newStatus ];
      if ( label && pkg.sender_id ) {
        await dispatchPushToUser( auth.admin as never, pkg.sender_id, {
          title: 'تحديث حالة الطرد',
          body: label,
          data: { type: 'package_status', packageId: packageRoute.id, status: newStatus },
        } );
      }
    }
    return json( mapPackageRow( data ) );
  }

  if ( request.method === 'POST' && packageRoute?.id && packageRoute.action === 'assign-to-trip' ) {
    const { data: pkg, error: pkgErr } = await auth.admin
      .from( 'packages' )
      .select( 'package_id, sender_id, carrier_id, status, trip_id, origin_city, destination_city' )
      .eq( 'package_id', packageRoute.id )
      .maybeSingle();
    if ( pkgErr ) {return packageServerError( 'lookup', pkgErr );}
    if ( !pkg ) {return json( { error: 'Package not found' }, 404 );}
    if ( pkg.status !== 'posted' || pkg.trip_id ) {
      return json( { error: 'Only an unassigned posted package can be assigned.' }, 409 );
    }
    const driver = await getDriverForUser( auth.admin, auth.canonicalUser.id );
    const isCarrier =
      pkg.carrier_id === auth.canonicalUser.id ||
      ( Boolean( driver?.driver_id ) && pkg.carrier_id === driver.driver_id );
    const isSender = pkg.sender_id === auth.canonicalUser.id;
    const isStaff = hasPermission( resolveAccessRole( auth.canonicalUser.role ), 'packages:assign' );
    if ( !isCarrier && !isSender && !isStaff ) {
      return json( { error: 'Not authorized to assign this package.' }, 403 );
    }
    const body = await request.json().catch( () => ( {} ) );
    const tripId = String( body.tripId ?? '' ).trim();
    if ( !tripId ) {return json( { error: 'tripId is required' }, 400 );}
    const { data: trip, error: tripErr } = await auth.admin
      .from( 'trips' )
      .select( 'trip_id, driver_id, available_seats, package_slots_remaining, trip_status, allow_packages, origin_city, destination_city' )
      .eq( 'trip_id', tripId )
      .maybeSingle();
    if ( tripErr ) {return json( { error: tripErr.message }, 500 );}
    if ( !trip ) {return json( { error: 'Trip not found' }, 404 );}
    if ( !trip.allow_packages ) {return json( { error: 'Trip does not accept packages' }, 400 );}
    if ( trip.trip_status !== 'open' ) {return json( { error: 'Trip is not open for packages' }, 400 );}
    const normalizeCity = ( value: unknown ) => String( value ?? '' ).trim().toLocaleLowerCase();
    if ( normalizeCity( trip.origin_city ) !== normalizeCity( pkg.origin_city ) ||
      normalizeCity( trip.destination_city ) !== normalizeCity( pkg.destination_city ) ) {
      return json( { error: 'Trip route must match the package origin and destination.' }, 409 );
    }
    if ( toNumber( trip.package_slots_remaining, 0 ) <= 0 ) {return json( { error: 'No package slots remaining on this trip' }, 400 );}

    // Atomically claim the slot with optimistic locking: only decrement if the
    // row still holds the value we read. A concurrent assignment that took the
    // last slot makes this update affect zero rows, so we refuse (409) instead
    // of overbooking. The CHECK constraint (package_slots_remaining >= 0) is the
    // database backstop.
    const remaining = toNumber( trip.package_slots_remaining, 0 );
    const { data: claimed, error: claimError } = await auth.admin
      .from( 'trips' )
      .update( { package_slots_remaining: Math.max( 0, remaining - 1 ) } )
      .eq( 'trip_id', tripId )
      .eq( 'package_slots_remaining', remaining )
      .eq( 'trip_status', 'open' )
      .eq( 'allow_packages', true )
      .gt( 'package_slots_remaining', 0 )
      .select( 'trip_id, driver_id' )
      .maybeSingle();
    if ( claimError ) {return packageServerError( 'assign-to-trip-claim', claimError );}
    if ( !claimed ) {return json( { error: 'No package slots remaining on this trip.' }, 409 );}

    const { data, error } = await auth.admin
      .from( 'packages' )
      .update( {
        trip_id: claimed.trip_id,
        carrier_id: claimed.driver_id,
        status: 'assigned',
      } )
      .eq( 'package_id', packageRoute.id )
      .eq( 'status', 'posted' )
      .is( 'trip_id', null )
      .select( '*' )
      .maybeSingle();
    if ( error || !data ) {
      // Restore the slot we optimistically claimed so a package-row failure does
      // not leak capacity.
      await auth.admin
        .from( 'trips' )
        .update( { package_slots_remaining: remaining } )
        .eq( 'trip_id', tripId )
        .eq( 'package_slots_remaining', Math.max( 0, remaining - 1 ) );
      if ( error ) {return packageServerError( 'assign-to-trip-package-update', error );}
      return json( { error: 'Package was assigned while this request was in progress.', code: 'package_status_conflict' }, 409 );
    }
    await auth.admin.from( 'package_events' ).insert( {
      package_id: packageRoute.id,
      event_type: 'assignment',
      event_status: 'assigned',
      notes: JSON.stringify( { trip_id: claimed.trip_id, driver_id: claimed.driver_id } ),
    } );
    return json( mapPackageRow( data ) );
  }

  if ( request.method === 'POST' && packageRoute?.id && packageRoute.action === 'verify-pickup' ) {
    const { data: pkg, error: pkgErr } = await auth.admin
      .from( 'packages' )
      .select( 'package_id, carrier_id, status, pickup_verification_code, pickup_verified' )
      .eq( 'package_id', packageRoute.id )
      .maybeSingle();
    if ( pkgErr ) {return packageServerError( 'verify-pickup-lookup', pkgErr );}
    if ( !pkg ) {return json( { error: 'Package not found' }, 404 );}
    // The assigned carrier (driver) or staff confirm collection from the sender.
    const driver = await getDriverForUser( auth.admin, auth.canonicalUser.id );
    const isCarrier =
      pkg.carrier_id === auth.canonicalUser.id ||
      ( Boolean( driver?.driver_id ) && pkg.carrier_id === driver.driver_id );
    const isStaff = hasPermission( resolveAccessRole( auth.canonicalUser.role ), 'packages:write' );
    if ( !isCarrier && !isStaff ) {
      return json( { error: 'Not authorized to verify pickup for this package.' }, 403 );
    }
    if ( pkg.pickup_verified ) {
      return json( { error: 'Pickup was already verified.' }, 409 );
    }
    if ( pkg.status !== 'assigned' ) {
      return json( { error: 'Package must be assigned to a carrier before pickup.' }, 409 );
    }
    const body = await request.json().catch( () => ( {} ) );
    const code = String( body.code ?? '' ).trim();
    if ( !code ) {return json( { error: 'A verification code is required.' }, 400 );}
    // Rate-limit per package so the 6-digit code cannot be brute-forced. Fails
    // closed: if the limiter is down, refuse rather than guess unguarded.
    const limited = await consumeRateLimit(
      auth.admin,
      `package-verify-pickup:${ packageRoute.id }`,
      10,
      { windowSeconds: 600, failClosed: true },
    );
    if ( limited ) {return limited;}
    // Codes are stored as SHA-256 hex hashes (migration 20261126020000).
    const submittedPickupHash = await hashVerificationCode( code );
    if ( !pkg.pickup_verification_code || !constantTimeEquals( submittedPickupHash, pkg.pickup_verification_code ) ) {
      return json( { error: 'Incorrect pickup code.' }, 403 );
    }
    const photo = typeof body.photo === 'string' ? body.photo.slice( 0, 1000 ) : null;
    const { data, error } = await auth.admin
      .from( 'packages' )
      .update( {
        pickup_verified: true,
        pickup_verified_at: new Date().toISOString(),
        pickup_photo: photo,
        status: 'in_transit',
      } )
      .eq( 'package_id', packageRoute.id )
      .eq( 'status', 'assigned' )
      .eq( 'pickup_verified', false )
      .select( '*' )
      .maybeSingle();
    if ( error ) {return packageServerError( 'verify-pickup-update', error );}
    if ( !data ) {return json( { error: 'Package changed while pickup was being confirmed.', code: 'package_status_conflict' }, 409 );}
    await auth.admin.from( 'package_events' ).insert( {
      package_id: packageRoute.id,
      event_type: 'pickup_verified',
      event_status: 'in_transit',
      notes: JSON.stringify( { photo: Boolean( photo ) } ),
    } );
    return json( mapPackageRow( data ) );
  }

  if ( request.method === 'POST' && packageRoute?.id && packageRoute.action === 'verify-delivery' ) {
    const { data: pkg, error: pkgErr } = await auth.admin
      .from( 'packages' )
      .select( 'package_id, carrier_id, status, pickup_verified, delivery_verification_code, delivery_verified' )
      .eq( 'package_id', packageRoute.id )
      .maybeSingle();
    if ( pkgErr ) {return packageServerError( 'lookup', pkgErr );}
    if ( !pkg ) {return json( { error: 'Package not found' }, 404 );}
    // The receiver is not always an app user, so the assigned carrier (who matches
    // the code the receiver physically presents) or staff may confirm delivery.
    // The sender receives the one-time code at booking, so sender authorization
    // here would let them self-assert delivery without a physical handoff.
    const driver = await getDriverForUser( auth.admin, auth.canonicalUser.id );
    const isCarrier =
      pkg.carrier_id === auth.canonicalUser.id ||
      ( Boolean( driver?.driver_id ) && pkg.carrier_id === driver.driver_id );
    const isStaff = hasPermission( resolveAccessRole( auth.canonicalUser.role ), 'packages:write' );
    if ( !isCarrier && !isStaff ) {
      return json( { error: 'Not authorized to verify delivery for this package.' }, 403 );
    }
    if ( pkg.delivery_verified ) {
      return json( { error: 'Delivery was already verified.' }, 409 );
    }
    if ( pkg.status !== 'in_transit' || !pkg.pickup_verified ) {
      return json( { error: 'Package must be in transit before delivery.' }, 409 );
    }
    const body = await request.json().catch( () => ( {} ) );
    const code = String( body.code ?? '' ).trim();
    if ( !code ) {return json( { error: 'A verification code is required.' }, 400 );}
    // Rate-limit per package so the delivery code cannot be brute-forced. The main
    // threat is a carrier guessing the receiver's code to fake a hand-off.
    const limited = await consumeRateLimit(
      auth.admin,
      `package-verify-delivery:${ packageRoute.id }`,
      10,
      { windowSeconds: 600, failClosed: true },
    );
    if ( limited ) {return limited;}
    // Codes are stored as SHA-256 hex hashes (migration 20261126020000).
    const submittedDeliveryHash = await hashVerificationCode( code );
    if ( !pkg.delivery_verification_code || !constantTimeEquals( submittedDeliveryHash, pkg.delivery_verification_code ) ) {
      return json( { error: 'Incorrect delivery code.' }, 403 );
    }
    const photo = typeof body.photo === 'string' ? body.photo.slice( 0, 1000 ) : null;
    const { data, error } = await auth.admin
      .from( 'packages' )
      .update( {
        delivery_verified: true,
        delivery_verified_at: new Date().toISOString(),
        delivery_photo: photo,
        status: 'delivered',
        delivered_at: new Date().toISOString(),
      } )
      .eq( 'package_id', packageRoute.id )
      .eq( 'status', 'in_transit' )
      .eq( 'pickup_verified', true )
      .eq( 'delivery_verified', false )
      .select( '*' )
      .maybeSingle();
    if ( error ) {return packageServerError( 'verify-delivery-update', error );}
    if ( !data ) {return json( { error: 'Package changed while delivery was being confirmed.', code: 'package_status_conflict' }, 409 );}
    await auth.admin.from( 'package_events' ).insert( {
      package_id: packageRoute.id,
      event_type: 'delivery_verified',
      event_status: 'delivered',
      notes: JSON.stringify( { photo: Boolean( photo ) } ),
    } );
    return json( mapPackageRow( data ) );
  }

  return undefined;
}
