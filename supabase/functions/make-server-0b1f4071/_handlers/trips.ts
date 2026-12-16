import {
    json,
    authenticateRequest,
    getAdminClient,
    matchesAuthenticatedUser,
    getDriverForUser,
    ensureDriverForUser,
    isApprovedDriver,
    buildProfilePayload,
    mapTripRow,
    mapBookingRow,
    fetchDriverProfiles,
    logUnhandledRouteError,
    cityCoord,
    parseEntityRoute,
} from './shared.ts';

import { hasPermission, resolveAccessRole } from '../_shared/rbac.ts';
import {
  calculateDirectPrice,
  toNumber,
} from '../_shared/pricing.ts';
import { dispatchPushToUser } from '../_shared/expo-push.ts';
import { isValidDateOnly, normalizeTimeOfDay, parsePositiveInteger } from '../_shared/trip-input.ts';


export async function handleTripRequest ( request: Request, path: string ) {
  const admin = getAdminClient();
  const url = new URL( request.url );

  if ( request.method === 'GET' && path === '/trips' ) {
    const limitParam = Math.min( Math.max( Number( url.searchParams.get( 'limit' ) ?? 50 ) || 50, 1 ), 100 );
    const { data, error } = await admin
      .from( 'trips' )
      .select( 'trip_id, driver_id, origin_city, destination_city, departure_date, departure_time, available_seats, price_per_seat, trip_status, allow_packages, package_capacity, vehicle_make, vehicle_model, notes, created_at' )
      .is( 'deleted_at', null )
      .in( 'trip_status', [ 'open', 'booked', 'in_progress' ] )
      .order( 'departure_time', { ascending: true } )
      .limit( limitParam );
    if ( error ) {return json( { error: 'Trip listing is temporarily unavailable' }, 503 );}
    const rows = Array.isArray( data ) ? data : [];
    const profiles = await fetchDriverProfiles( admin, rows.map( ( row: Record<string, unknown> ) => String( row.driver_id ?? '' ) ) );
    return json( rows.map( ( row: Record<string, unknown> ) => mapTripRow( row, profiles[ String( row.driver_id ?? '' ) ] ) ) );
  }

  if ( request.method === 'GET' && path === '/trips/search' ) {
    let query = admin
      .from( 'trips' )
      .select( 'trip_id, driver_id, origin_city, destination_city, departure_date, departure_time, available_seats, price_per_seat, trip_status, allow_packages, package_capacity, vehicle_make, vehicle_model, notes, created_at' )
      .is( 'deleted_at', null );
    const from = url.searchParams.get( 'from' );
    const to = url.searchParams.get( 'to' );
    const date = url.searchParams.get( 'date' );
    const seats = url.searchParams.get( 'seats' );
    // Escape ILIKE metacharacters (%, _) so a user-supplied search term cannot
    // act as a wildcard pattern. The surrounding %…% is added by us, not them.
    const escapeLike = ( s: string ) => s.replace( /[%_\\]/g, '\\$&' );
    if ( from ) {query = query.ilike( 'origin_city', `%${ escapeLike( from ) }%` );}
    if ( to ) {query = query.ilike( 'destination_city', `%${ escapeLike( to ) }%` );}
    if ( date ) {
      if ( !isValidDateOnly( date ) ) {return json( { error: 'date must be a valid YYYY-MM-DD calendar date.' }, 400 );}
      query = query.eq( 'departure_date', date );
    }
    if ( seats ) {
      const requestedSeats = parsePositiveInteger( seats );
      if ( requestedSeats === null ) {return json( { error: 'seats must be a positive integer.' }, 400 );}
      query = query.gte( 'available_seats', requestedSeats );
    }
    const { data, error } = await query.in( 'trip_status', [ 'open', 'booked', 'in_progress' ] ).order( 'departure_time' );
    if ( error ) {
      logUnhandledRouteError( error, request );
      return json( { error: 'Trip search is temporarily unavailable' }, 503 );
    }
    const rows = Array.isArray( data ) ? data : [];
    const profiles = await fetchDriverProfiles( admin, rows.map( ( row: Record<string, unknown> ) => String( row.driver_id ?? '' ) ) );
    return json( rows.map( ( row: Record<string, unknown> ) => mapTripRow( row, profiles[ String( row.driver_id ?? '' ) ] ) ) );
  }

  if ( request.method === 'POST' && path === '/trips/calculate-price' ) {
    const body = await request.json().catch( () => ( {} ) );
    const type = body.type === 'package' ? 'package' : 'passenger';
    return json( calculateDirectPrice( type, body.weight, body.distance_km, body.base_price ) );
  }

  const tripRoute = parseEntityRoute( path, 'trips' );
  if ( request.method === 'GET' && tripRoute?.action === 'bookings' ) {
    return handleBookingCollectionForTrip( request, tripRoute.id );
  }

  if ( request.method === 'GET' && tripRoute?.id === 'user' ) {
    const auth = await authenticateRequest( request );
    if ( 'error' in auth ) {return auth.error;}
    const requestedUserId = tripRoute.action ?? '';
    if ( !matchesAuthenticatedUser( auth, requestedUserId ) ) {
      return json( { error: 'Trip route is not authorized for this user.' }, 403 );
    }
    const driver = await ensureDriverForUser( auth.admin, auth.canonicalUser );
    // A driver-mode user who has not submitted documents has no drivers row yet, so
    // there are no trips to list. Querying with a null driver_id would error.
    if ( !driver.driver_id ) {return json( [] );}
    const { data, error } = await auth.admin
      .from( 'trips' )
      .select( 'trip_id, driver_id, origin_city, destination_city, departure_date, departure_time, available_seats, price_per_seat, trip_status, allow_packages, package_capacity, vehicle_make, vehicle_model, notes, created_at' )
      .eq( 'driver_id', driver.driver_id )
      .order( 'departure_time', { ascending: false } );
    if ( error ) {return json( { error: 'Internal server error' }, 500 );}
    const profile = await buildProfilePayload( auth.admin, auth.canonicalUser );
    return json( ( Array.isArray( data ) ? data : [] ).map( ( row: Record<string, unknown> ) => mapTripRow( row, profile ) ) );
  }

  if ( request.method === 'GET' && tripRoute?.id ) {
    const { data, error } = await admin
      .from( 'trips' )
      .select( 'trip_id, driver_id, origin_city, destination_city, departure_date, departure_time, available_seats, price_per_seat, trip_status, allow_packages, package_capacity, vehicle_make, vehicle_model, notes, created_at' )
      .eq( 'trip_id', tripRoute.id )
      .maybeSingle();
    if ( error ) {return json( { error: 'Internal server error' }, 500 );}
    if ( !data ) {return json( { error: 'Trip not found' }, 404 );}
    const profiles = await fetchDriverProfiles( admin, [ String( data.driver_id ?? '' ) ] );
    return json( mapTripRow( data, profiles[ String( data.driver_id ?? '' ) ] ) );
  }

  if ( request.method === 'POST' && path === '/trips' ) {
    const auth = await authenticateRequest( request );
    if ( 'error' in auth ) {return auth.error;}
    const body = await request.json().catch( () => ( {} ) );
    const driver = await ensureDriverForUser( auth.admin, auth.canonicalUser );
    if ( !isApprovedDriver( auth.canonicalUser, driver, Boolean( auth.authUser.email_confirmed_at ) ) ) {
      return json( { error: 'Driver approval is required before publishing rides' }, 403 );
    }

    // ── Trust gate: wallet standing ──────────────────────────────────────────
    // A frozen or closed wallet means the account is under review; a driver must
    // not be able to publish trips and collect payments in that state.
    const { data: driverWallet, error: driverWalletErr } = await auth.admin
      .from( 'wallets' )
      .select( 'wallet_status' )
      .eq( 'user_id', auth.canonicalUser.id )
      .maybeSingle();
    if ( driverWalletErr ) {
      console.error( '[trips] wallet status check failed', driverWalletErr.message );
      return json( { error: 'Unable to verify account standing. Please try again.', code: 'wallet_check_failed' }, 503 );
    }
    const driverWalletStatus = String( driverWallet?.wallet_status ?? 'unavailable' ).toLowerCase();
    if ( driverWalletStatus === 'frozen' ) {
      return json( { error: 'Your wallet is frozen and must be reviewed before publishing rides.', code: 'wallet_frozen' }, 403 );
    }
    if ( driverWalletStatus === 'closed' ) {
      return json( { error: 'Your wallet is closed. Restore it before publishing rides.', code: 'wallet_closed' }, 403 );
    }
    const departureDate = body.date;
    const departureTime = normalizeTimeOfDay( body.time );
    if ( !isValidDateOnly( departureDate ) || !departureTime ) {
      return json( { error: 'A valid departure date (YYYY-MM-DD) and local time (HH:mm) are required.' }, 400 );
    }
    const availableSeats = parsePositiveInteger( body.seats );
    if ( availableSeats === null ) {return json( { error: 'Seats must be a positive integer.' }, 400 );}
    const vehicleParts = String( body.carModel ?? '' ).trim().split( /\s+/ ).filter( Boolean );
    const [ vehicleMake = null, ...vehicleRest ] = vehicleParts;
    const { data, error } = await auth.admin
      .from( 'trips' )
      .insert( {
        driver_id: driver.driver_id,
        origin_city: body.from,
        destination_city: body.to,
        departure_time: departureTime,
        departure_date: departureDate,
        available_seats: availableSeats,
        price_per_seat: toNumber( body.price, 0 ),
        trip_status: 'open',
        allow_packages: Boolean( body.acceptsPackages ),
        package_capacity: body.packageCapacity === 'large' ? 3 : body.packageCapacity === 'medium' ? 2 : body.packageCapacity === 'small' ? 1 : 0,
        package_slots_remaining: body.packageCapacity === 'large' ? 3 : body.packageCapacity === 'medium' ? 2 : body.packageCapacity === 'small' ? 1 : 0,
        vehicle_make: vehicleMake,
        vehicle_model: vehicleRest.length > 0 ? vehicleRest.join( ' ' ) : body.carModel ?? null,
        notes: body.note ?? null,
      } )
      .select( 'trip_id, driver_id, origin_city, destination_city, departure_date, departure_time, available_seats, price_per_seat, trip_status, allow_packages, package_capacity, vehicle_make, vehicle_model, notes, created_at' )
      .single();
    if ( error ) {return json( { error: 'Internal server error' }, 500 );}
    return json( mapTripRow( data, await buildProfilePayload( auth.admin, auth.canonicalUser ) ) );
  }

  if ( request.method === 'POST' && tripRoute?.id && ( tripRoute.action === 'start' || tripRoute.action === 'complete' ) ) {
    const auth = await authenticateRequest( request );
    if ( 'error' in auth ) {return auth.error;}
    const { data: tripRow, error: tripErr } = await auth.admin
      .from( 'trips' )
      .select( 'trip_id, driver_id, trip_status' )
      .eq( 'trip_id', tripRoute.id )
      .maybeSingle();
    if ( tripErr ) {return json( { error: 'Unable to verify trip.' }, 500 );}
    if ( !tripRow ) {return json( { error: 'Trip not found' }, 404 );}
    const driver = await getDriverForUser( auth.admin, auth.canonicalUser.id );
    const isOwner = Boolean( driver?.driver_id ) && String( tripRow.driver_id ) === String( driver.driver_id );
    const canManageTrips = hasPermission( resolveAccessRole( auth.canonicalUser.role ), 'rides:assign' );
    if ( !isOwner && !canManageTrips ) {
      return json( { error: 'Not authorized to transition this trip.' }, 403 );
    }
    const nextStatus = tripRoute.action === 'start' ? 'in_progress' : 'completed';
    if ( tripRoute.action === 'start' && !['open', 'booked'].includes( String( tripRow.trip_status ) ) ) {
      return json( { error: 'Only open or booked trips can be started.' }, 409 );
    }
    if ( tripRoute.action === 'complete' && !['open', 'booked', 'in_progress'].includes( String( tripRow.trip_status ) ) ) {
      return json( { error: 'Only active trips can be completed.' }, 409 );
    }
    const { data: updated, error: updateErr } = await auth.admin
      .from( 'trips' )
      .update( { trip_status: nextStatus, updated_at: new Date().toISOString() } )
      .eq( 'trip_id', tripRoute.id )
      .select( 'trip_id, driver_id, origin_city, destination_city, departure_date, departure_time, available_seats, price_per_seat, trip_status, allow_packages, package_capacity, vehicle_make, vehicle_model, notes, created_at' )
      .single();
    if ( updateErr || !updated ) {return json( { error: 'Unable to update trip status.' }, 500 );}

    if ( nextStatus === 'completed' ) {
      await auth.admin
        .from( 'bookings' )
        .update( { booking_status: 'completed', updated_at: new Date().toISOString() } )
        .eq( 'trip_id', tripRoute.id )
        .in( 'booking_status', [ 'confirmed', 'checked_in' ] );
    }

    const profiles = await fetchDriverProfiles( auth.admin, [ String( updated.driver_id ?? '' ) ] );
    return json( mapTripRow( updated, profiles[ String( updated.driver_id ?? '' ) ] ) );
  }

  if ( ( request.method === 'PUT' || request.method === 'DELETE' || ( request.method === 'POST' && tripRoute?.action === 'publish' ) ) && tripRoute?.id ) {
    const auth = await authenticateRequest( request );
    if ( 'error' in auth ) {return auth.error;}
    // IDOR guard: verify the caller owns the trip or has trip management permission.
    const { data: tripOwner, error: tripOwnerErr } = await auth.admin
      .from( 'trips' )
      .select( 'trip_id, driver_id' )
      .eq( 'trip_id', tripRoute.id )
      .maybeSingle();
    if ( tripOwnerErr ) {return json( { error: tripOwnerErr.message }, 500 );}
    if ( !tripOwner ) {return json( { error: 'Trip not found' }, 404 );}
    const driver = await getDriverForUser( auth.admin, auth.canonicalUser.id );
    const isOwner = driver !== null && Boolean( driver.driver_id ) && String( tripOwner.driver_id ) === String( driver.driver_id );
    const canManageTrips = hasPermission( resolveAccessRole( auth.canonicalUser.role ), 'rides:assign' );
    if ( !isOwner && !canManageTrips ) {
      return json( { error: 'Not authorized to modify this trip.' }, 403 );
    }
    if ( isOwner && ( !driver || !isApprovedDriver( auth.canonicalUser, driver, Boolean( auth.authUser.email_confirmed_at ) ) ) ) {
      return json( { error: 'Driver approval is required before publishing rides' }, 403 );
    }
    // ── Trust gate: wallet standing (publish / update path) ──────────────────
    if ( isOwner && ( request.method === 'POST' || request.method === 'PUT' ) ) {
      const { data: pubWallet, error: pubWalletErr } = await auth.admin
        .from( 'wallets' )
        .select( 'wallet_status' )
        .eq( 'user_id', auth.canonicalUser.id )
        .maybeSingle();
      if ( pubWalletErr ) {
        console.error( '[trips] wallet status check (publish) failed', pubWalletErr.message );
        return json( { error: 'Unable to verify account standing. Please try again.', code: 'wallet_check_failed' }, 503 );
      }
      const pubWalletStatus = String( pubWallet?.wallet_status ?? 'unavailable' ).toLowerCase();
      if ( pubWalletStatus === 'frozen' ) {
        return json( { error: 'Your wallet is frozen and must be reviewed before publishing rides.', code: 'wallet_frozen' }, 403 );
      }
      if ( pubWalletStatus === 'closed' ) {
        return json( { error: 'Your wallet is closed. Restore it before publishing rides.', code: 'wallet_closed' }, 403 );
      }
    }
    if ( request.method === 'DELETE' ) {
      const { error } = await auth.admin
        .from( 'trips' )
        .update( { trip_status: 'cancelled', deleted_at: new Date().toISOString() } )
        .eq( 'trip_id', tripRoute.id )
        .eq( 'driver_id', tripOwner.driver_id );
      return error ? json( { error: 'Internal server error' }, 500 ) : json( { success: true } );
    }
    if ( request.method === 'POST' ) {
      const { error } = await auth.admin
        .from( 'trips' )
        .update( { trip_status: 'open' } )
        .eq( 'trip_id', tripRoute.id )
        .eq( 'driver_id', tripOwner.driver_id );
      return error ? json( { error: 'Internal server error' }, 500 ) : json( { success: true } );
    }
    const body = await request.json().catch( () => ( {} ) );
    const patch: Record<string, unknown> = {};
    if ( body.from ) {patch.origin_city = body.from;}
    if ( body.to ) {patch.destination_city = body.to;}
    if ( body.date !== undefined ) {
      if ( !isValidDateOnly( body.date ) ) {return json( { error: 'date must be a valid YYYY-MM-DD calendar date.' }, 400 );}
      patch.departure_date = body.date;
    }
    if ( body.time !== undefined ) {
      const normalizedTime = normalizeTimeOfDay( body.time );
      if ( !normalizedTime ) {return json( { error: 'time must use 24-hour HH:mm format.' }, 400 );}
      patch.departure_time = normalizedTime;
    }
    if ( body.seats !== undefined ) {
      const availableSeats = parsePositiveInteger( body.seats );
      if ( availableSeats === null ) {return json( { error: 'Seats must be a positive integer.' }, 400 );}
      patch.available_seats = availableSeats;
    }
    if ( typeof body.price === 'number' ) {patch.price_per_seat = body.price;}
    if ( typeof body.status === 'string' ) {patch.trip_status = body.status === 'active' ? 'open' : body.status;}
    if ( typeof body.note === 'string' ) {patch.notes = body.note;}
    const { data, error } = await auth.admin
      .from( 'trips' )
      .update( patch )
      .eq( 'trip_id', tripRoute.id )
      .eq( 'driver_id', tripOwner.driver_id )
      .select( 'trip_id, driver_id, origin_city, destination_city, departure_date, departure_time, available_seats, price_per_seat, trip_status, allow_packages, package_capacity, vehicle_make, vehicle_model, notes, created_at' )
      .single();
    if ( error ) {return json( { error: 'Internal server error' }, 500 );}
    const profiles = await fetchDriverProfiles( auth.admin, [ String( data.driver_id ?? '' ) ] );
    return json( mapTripRow( data, profiles[ String( data.driver_id ?? '' ) ] ) );
  }

  return undefined;
}

export async function handleBookingCollectionForTrip ( request: Request, tripId: string ) {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) {return auth.error;}
  // Booking rows contain passenger identifiers and payment state. Authentication
  // alone is not sufficient: only the trip's driver or a rides manager may list
  // every booking for a trip.
  const { data: trip, error: tripError } = await auth.admin
    .from( 'trips' )
    .select( 'trip_id, driver_id' )
    .eq( 'trip_id', tripId )
    .maybeSingle();
  if ( tripError ) {return json( { error: 'Unable to verify trip access.' }, 500 );}
  if ( !trip ) {return json( { error: 'Trip not found.' }, 404 );}
  const driver = await getDriverForUser( auth.admin, auth.canonicalUser.id );
  const isTripOwner = driver !== null && Boolean( driver.driver_id ) && String( driver.driver_id ) === String( trip.driver_id );
  const canManageTrips = hasPermission( resolveAccessRole( auth.canonicalUser.role ), 'rides:assign' );
  if ( !isTripOwner && !canManageTrips ) {
    return json( { error: 'Not authorized to view bookings for this trip.' }, 403 );
  }

  const { data, error } = await auth.admin
    .from( 'bookings' )
    .select( '*' )
    .eq( 'trip_id', tripId )
    .order( 'created_at', { ascending: false } );
  if ( error ) {return json( { error: 'Internal server error' }, 500 );}
  return json( ( Array.isArray( data ) ? data : [] ).map( mapBookingRow ) );
}

export async function handleCancelTrip ( request: Request ) {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) {return auth.error;}

  const role = resolveAccessRole( auth.canonicalUser.role );
  const canCancelAny = hasPermission( role, 'rides:cancel_any' ) || hasPermission( role, 'packages:cancel_any' );

  const body = await request.json().catch( () => null );
  if ( !body || typeof body !== 'object' || Array.isArray( body ) ) {
    return json( { error: 'A valid trip cancellation request is required.' }, 400 );
  }
  const tripId = String( body.tripId ?? '' );
  const reason = String( body.reason ?? '' ).trim();
  if ( !tripId || tripId.length > 128 || reason.length < 2 || reason.length > 500 ) {
    return json( { error: 'A trip ID and a reason between 2 and 500 characters are required.' }, 400 );
  }

  const { admin, canonicalUser } = auth;
  const { data: trip, error: fetchError } = await admin
    .from( 'trips' )
    .select( 'trip_id, driver_id, trip_status' )
    .eq( 'trip_id', tripId )
    .maybeSingle();

  if ( fetchError ) {return json( { error: fetchError.message }, 500 );}
  if ( !trip ) {return json( { error: 'Trip not found' }, 404 );}
  const driver = await getDriverForUser( admin, canonicalUser.id );
  const isTripDriver = driver !== null && Boolean( driver.driver_id ) && String( trip.driver_id ) === String( driver.driver_id );
  if ( !canCancelAny && !isTripDriver ) {return json( { error: 'Unauthorized' }, 403 );}
  if ( trip.trip_status === 'cancelled' ) {return json( { error: 'Trip already cancelled' }, 409 );}
  if ( trip.trip_status === 'completed' ) {return json( { error: 'Cannot cancel completed trip' }, 409 );}

  const { data: bookings, error: bookingsError } = await admin
    .from( 'bookings' )
    .select( 'booking_id, passenger_id, payment_status, booking_status' )
    .eq( 'trip_id', tripId )
    .in( 'booking_status', [ 'pending_payment', 'pending_driver', 'confirmed' ] );

  if ( bookingsError ) {return json( { error: bookingsError.message }, 500 );}

  const activeBookings = bookings ?? [];
  const refundBookings = activeBookings.filter((booking: Record<string, unknown>) =>
    ['paid', 'held', 'succeeded', 'settled', 'captured'].includes(String(booking.payment_status ?? '').toLowerCase())
  );

  // Refund first: app_refund_booking_on_cancel locks the booking and restores
  // its seats. Marking bookings cancelled before this RPC would suppress the
  // seat restoration. Any failed refund aborts trip cancellation.
  for (const booking of refundBookings) {
    const { error: refundError } = await admin.rpc('app_refund_booking_on_cancel', {
      p_booking_id: String(booking.booking_id),
    });
    if (refundError) {
      console.error('[trip-service] booking refund failed', { code: refundError.code });
      return json({ error: 'A booking refund could not be completed. The trip remains active; retry after the refund issue is resolved.' }, 502);
    }
  }

  const { data: cancelledTrip, error: tripUpdateError } = await admin
    .from('trips')
    .update({ trip_status: 'cancelled', deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('trip_id', tripId)
    .eq('trip_status', trip.trip_status)
    .select('trip_id')
    .maybeSingle();

  if (tripUpdateError) {return json({ error: tripUpdateError.message }, 500);}
  if (!cancelledTrip) {return json({ error: 'Trip state changed; reload and try again.' }, 409);}

  const refundBookingIds = new Set(refundBookings.map((booking: Record<string, unknown>) => String(booking.booking_id)));
  const unpaidBookingIds = activeBookings
    .filter((booking: Record<string, unknown>) => !refundBookingIds.has(String(booking.booking_id)))
    .map((booking: Record<string, unknown>) => String(booking.booking_id));

  if (unpaidBookingIds.length > 0) {
    const { error: bookingUpdateError } = await admin
      .from('bookings')
      .update({ booking_status: 'cancelled', updated_at: new Date().toISOString() })
      .in('booking_id', unpaidBookingIds);
    if (bookingUpdateError) {return json({ error: bookingUpdateError.message }, 500);}
  }
  if ( activeBookings.length > 0 ) {
    const bookingIds = activeBookings.map( ( booking: Record<string, unknown> ) => String( booking.booking_id ) );
    const { error: bookingUpdateError } = await admin
      .from( 'bookings' )
      .update( {
        booking_status: 'cancelled',
        updated_at: new Date().toISOString(),
      } )
      .in( 'booking_id', bookingIds );

    if ( bookingUpdateError ) {return json( { error: bookingUpdateError.message }, 500 );}

    await admin.from( 'notifications' ).insert(
      activeBookings.map( ( booking: Record<string, unknown> ) => ( {
        user_id: booking.passenger_id,
        type: 'trip_cancelled',
        title: 'Trip Cancelled',
        message: `Your trip has been cancelled by the driver. Reason: ${ reason }`,
        metadata: { bookingId: booking.booking_id, tripId },
        read: false,
        is_read: false,
      } ) ),
    );

    // Fire push to every affected passenger.
    for ( const booking of activeBookings as Array<Record<string, unknown>> ) {
      void dispatchPushToUser( admin as never, String( booking.passenger_id ), {
        title: 'Trip Cancelled',
        body: `Your trip has been cancelled by the driver. Reason: ${ reason }`,
        data: { type: 'trip_cancelled', bookingId: String( booking.booking_id ), tripId },
      } );
    }
  }

  return json( {
    ok: true,
    refundRequired: refundBookings.some((booking: Record<string, unknown>) => String(booking.payment_status ?? '').toLowerCase() !== 'held'),
    holdReleaseRequired: refundBookings.some((booking: Record<string, unknown>) => String(booking.payment_status ?? '').toLowerCase() === 'held'),
  } );
}

function haversineKm( a: { lat: number; lng: number }, b: { lat: number; lng: number } ): number {
  const toRad = ( d: number ) => ( d * Math.PI ) / 180;
  const R = 6371;
  const dLat = toRad( b.lat - a.lat );
  const dLng = toRad( b.lng - a.lng );
  const sinLat = Math.sin( dLat / 2 );
  const sinLng = Math.sin( dLng / 2 );
  const h = sinLat * sinLat + Math.cos( toRad( a.lat ) ) * Math.cos( toRad( b.lat ) ) * sinLng * sinLng;
  return Number( ( 2 * R * Math.asin( Math.sqrt( h ) ) ).toFixed( 1 ) );
}

export async function handleGetLiveTrip ( request: Request, explicitId?: string ) {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) {return auth.error;}

  const url = new URL( request.url );
  const requestedId = explicitId?.trim() || url.searchParams.get( 'tripId' )?.trim() || url.searchParams.get( 'bookingId' )?.trim() || '';

  let booking: Record<string, unknown> | null = null;
  if ( requestedId ) {
    const { data: byBooking } = await auth.admin
      .from( 'bookings' )
      .select( 'booking_id, trip_id, passenger_id, seats_requested, amount, created_at, booking_status' )
      .or( `booking_id.eq.${ requestedId },trip_id.eq.${ requestedId }` )
      .eq( 'passenger_id', auth.canonicalUser.id )
      .order( 'created_at', { ascending: false } )
      .limit( 1 )
      .maybeSingle();
    booking = byBooking ?? null;
  } else {
    const { data: latestBooking, error: bookingError } = await auth.admin
      .from( 'bookings' )
      .select( 'booking_id, trip_id, passenger_id, seats_requested, amount, created_at, booking_status' )
      .eq( 'passenger_id', auth.canonicalUser.id )
      .in( 'booking_status', [ 'confirmed', 'checked_in', 'pending_driver' ] )
      .order( 'created_at', { ascending: false } )
      .limit( 1 )
      .maybeSingle();
    if ( bookingError ) {return json( { error: bookingError.message }, 500 );}
    booking = latestBooking ?? null;
  }

  // Fallback for driver viewing their own live trip by tripId or active in_progress trip
  let targetTripId = booking?.trip_id ? String( booking.trip_id ) : '';
  if ( !targetTripId ) {
    const driver = await getDriverForUser( auth.admin, auth.canonicalUser.id );
    if ( requestedId ) {
      targetTripId = requestedId;
    } else if ( driver?.driver_id ) {
      const { data: activeDriverTrip } = await auth.admin
        .from( 'trips' )
        .select( 'trip_id' )
        .eq( 'driver_id', driver.driver_id )
        .in( 'trip_status', [ 'in_progress', 'booked', 'open' ] )
        .order( 'departure_time', { ascending: true } )
        .limit( 1 )
        .maybeSingle();
      if ( activeDriverTrip?.trip_id ) {
        targetTripId = String( activeDriverTrip.trip_id );
      }
    }
  }

  if ( !targetTripId ) {return json( { snapshot: null } );}

  const [ { data: trip }, { data: presence } ] = await Promise.all( [
    auth.admin
      .from( 'trips' )
      .select( 'trip_id, driver_id, origin_city, destination_city, departure_time, price_per_seat, trip_status, vehicle_make, vehicle_model' )
      .eq( 'trip_id', targetTripId )
      .maybeSingle(),
    auth.admin
      .from( 'trip_presence' )
      .select( 'last_location, last_heartbeat_at' )
      .eq( 'trip_id', targetTripId )
      .maybeSingle(),
  ] );

  if ( !trip ) {return json( { snapshot: null } );}

  const driverId = String( trip.driver_id ?? '' );
  const [ { data: driverRow }, { data: vehicleRows }, { count: driverTripCount } ] = await Promise.all( [
    auth.admin.from( 'drivers' ).select( 'driver_id, user_id, vehicle_id, rating' ).eq( 'driver_id', driverId ).maybeSingle(),
    auth.admin.from( 'vehicles' ).select( '*' ).eq( 'driver_id', driverId ).order( 'created_at', { ascending: false } ).limit( 5 ),
    auth.admin.from( 'trips' ).select( 'trip_id', { count: 'exact', head: true } ).eq( 'driver_id', driverId ),
  ] );

  const driverUserId = String( driverRow?.user_id ?? driverId );
  const [ { data: driverUser }, { data: ratingsData } ] = await Promise.all( [
    auth.admin.from( 'users' ).select( 'id, full_name, phone_number, avatar_url' ).eq( 'id', driverUserId ).maybeSingle(),
    auth.admin.from( 'ratings' ).select( 'score' ).eq( 'driver_id', driverUserId ).limit( 100 ),
  ] );

  const ratingScores = ( Array.isArray( ratingsData ) ? ratingsData : [] )
    .map( ( r: Record<string, unknown> ) => Number( r.score ) )
    .filter( ( n ) => Number.isFinite( n ) && n > 0 );
  const avgRating = ratingScores.length > 0
    ? Number( ( ratingScores.reduce( ( a, b ) => a + b, 0 ) / ratingScores.length ).toFixed( 2 ) )
    : Number( driverRow?.rating ?? 0 );

  const vehiclesList = Array.isArray( vehicleRows ) ? vehicleRows : [];
  const primaryVehicle = vehiclesList.find( ( v: Record<string, unknown> ) => v.vehicle_id === driverRow?.vehicle_id ) ?? vehiclesList[ 0 ] ?? null;
  const fallbackModel = [ trip.vehicle_make, trip.vehicle_model ].filter( Boolean ).join( ' ' ).trim();
  const vehicleModel = primaryVehicle
    ? ( [ primaryVehicle.make, primaryVehicle.model ].filter( Boolean ).join( ' ' ).trim() || String( primaryVehicle.vehicle_type ?? 'Wasel Vehicle' ) )
    : ( fallbackModel || 'Assigned vehicle' );

  const fromCoord = cityCoord( trip.origin_city );
  const toCoord = cityCoord( trip.destination_city );
  const driverPosition = presence?.last_location?.lat && ( presence.last_location.lng ?? presence.last_location.lon )
    ? {
      lat: Number( presence.last_location.lat ),
      lng: Number( presence.last_location.lng ?? presence.last_location.lon ),
    }
    : fromCoord;

  const totalDistanceKm = Math.max( haversineKm( fromCoord, toCoord ), 1 );
  const remainingKm = haversineKm( driverPosition, toCoord );
  const progress = trip.trip_status === 'completed'
    ? 100
    : Math.max( 0, Math.min( 99, Math.round( ( ( totalDistanceKm - remainingKm ) / totalDistanceKm ) * 100 ) ) );
  const timeLeftMinutes = trip.trip_status === 'completed' ? 0 : Math.max( 1, Math.round( ( remainingKm / 65 ) * 60 ) );
  const shareRef = String( booking?.booking_id ?? trip.trip_id );

  return json( {
    snapshot: {
      bookingId: booking?.booking_id ? String( booking.booking_id ) : null,
      tripId: String( trip.trip_id ),
      status: trip.trip_status === 'completed' ? 'completed' : trip.trip_status === 'in_progress' ? 'en_route' : 'en_route_to_pickup',
      from: String( trip.origin_city ?? 'Origin' ),
      fromCoord,
      to: String( trip.destination_city ?? 'Destination' ),
      toCoord,
      driver: {
        id: driverId,
        name: String( driverUser?.full_name ?? 'Wasel Driver' ),
        rating: avgRating,
        trips: driverTripCount ?? 0,
        img: String( driverUser?.avatar_url ?? '' ),
        phone: String( driverUser?.phone_number ?? '' ),
        initials: String( driverUser?.full_name ?? 'WD' ).slice( 0, 2 ).toUpperCase(),
      },
      vehicle: {
        model: vehicleModel,
        color: String( primaryVehicle?.color ?? '' ),
        plate: String( primaryVehicle?.plate_number ?? '' ),
        year: primaryVehicle?.year ? Number( primaryVehicle.year ) : new Date().getFullYear(),
      },
      price: Number( booking?.amount ?? trip.price_per_seat ?? 0 ),
      startedAt: String( booking?.created_at ?? trip.departure_time ?? new Date().toISOString() ),
      estimatedArrival: String( trip.departure_time ?? new Date().toISOString() ),
      totalDistanceKm,
      passengers: Number( booking?.seats_requested ?? 1 ),
      shareCode: shareRef.slice( 0, 8 ).toUpperCase(),
      progress,
      timeLeftMinutes,
      driverPosition,
      waypoints: [
        { label: String( trip.origin_city ?? 'Origin' ), coord: fromCoord },
        { label: String( trip.destination_city ?? 'Destination' ), coord: toCoord },
      ],
      heartbeatAt: presence?.last_heartbeat_at ?? null,
      telemetryFresh: Boolean( presence?.last_heartbeat_at ),
    },
  } );
}
