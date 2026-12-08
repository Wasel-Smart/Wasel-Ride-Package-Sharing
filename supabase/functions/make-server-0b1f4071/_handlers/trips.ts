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


export async function handleTripRequest ( request: Request, path: string ) {
  const admin = getAdminClient();
  const url = new URL( request.url );

  if ( request.method === 'GET' && path === '/trips' ) {
    const limitParam = Math.min( Math.max( Number( url.searchParams.get( 'limit' ) ?? 50 ) || 50, 1 ), 100 );
    const { data, error } = await admin
      .from( 'trips' )
      .select( 'id, driver_id, origin, destination, departure_date, departure_time, available_seats, price_per_seat, status, allow_packages, package_slots_remaining, vehicle_make, vehicle_model, notes, created_at' )
      .is( 'deleted_at', null )
      .in( 'status', [ 'published', 'in-progress' ] )
      .order( 'departure_date', { ascending: true } )
      .limit( limitParam );
    if ( error ) {return json( { error: 'Trip listing is temporarily unavailable' }, 503 );}
    const rows = Array.isArray( data ) ? data : [];
    const profiles = await fetchDriverProfiles( admin, rows.map( ( row: Record<string, unknown> ) => String( row.driver_id ?? '' ) ) );
    return json( rows.map( ( row: Record<string, unknown> ) => mapTripRow( row, profiles[ String( row.driver_id ?? '' ) ] ) ) );
  }

  if ( request.method === 'GET' && path === '/trips/search' ) {
    let query = admin
      .from( 'trips' )
      .select( 'id, driver_id, origin, destination, departure_date, departure_time, available_seats, price_per_seat, status, allow_packages, package_slots_remaining, vehicle_make, vehicle_model, notes, created_at' )
      .is( 'deleted_at', null );
    const from = url.searchParams.get( 'from' );
    const to = url.searchParams.get( 'to' );
    const date = url.searchParams.get( 'date' );
    const seats = url.searchParams.get( 'seats' );
    // Escape ILIKE metacharacters (%, _) so a user-supplied search term cannot
    // act as a wildcard pattern. The surrounding %…% is added by us, not them.
    const escapeLike = ( s: string ) => s.replace( /[%_\\]/g, '\\$&' );
    if ( from ) {query = query.ilike( 'origin', `%${ escapeLike( from ) }%` );}
    if ( to ) {query = query.ilike( 'destination', `%${ escapeLike( to ) }%` );}
    if ( date ) {query = query.eq( 'departure_date', date );}
    if ( seats ) {query = query.gte( 'available_seats', Number( seats ) );}
    const { data, error } = await query.in( 'status', [ 'published', 'in-progress' ] ).order( 'departure_date' );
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
      .select( 'id, driver_id, origin, destination, departure_date, departure_time, available_seats, price_per_seat, status, allow_packages, package_slots_remaining, vehicle_make, vehicle_model, notes, created_at' )
      .eq( 'driver_id', driver.driver_id )
      .order( 'departure_time', { ascending: false } );
    if ( error ) {return json( { error: 'Internal server error' }, 500 );}
    const profile = await buildProfilePayload( auth.admin, auth.canonicalUser );
    return json( ( Array.isArray( data ) ? data : [] ).map( ( row: Record<string, unknown> ) => mapTripRow( row, profile ) ) );
  }

  if ( request.method === 'GET' && tripRoute?.id ) {
    const { data, error } = await admin
      .from( 'trips' )
      .select( 'id, driver_id, origin, destination, departure_date, departure_time, available_seats, price_per_seat, status, allow_packages, package_slots_remaining, vehicle_make, vehicle_model, notes, created_at' )
      .eq( 'id', tripRoute.id )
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
    const departureDate = String( body.date ?? '' );
    const departureTime = String( body.time ?? '' );
    const from = String( body.from ?? '' ).trim();
    const to = String( body.to ?? '' ).trim();
    const seats = Number( body.seats );
    const price = Number( body.price );
    if ( !from || !to || from.toLowerCase() === to.toLowerCase() ||
      !/^\d{4}-\d{2}-\d{2}$/.test( departureDate ) ||
      !/^\d{2}:\d{2}$/.test( departureTime ) ||
      !Number.isInteger( seats ) || seats < 1 || seats > 8 ||
      !Number.isFinite( price ) || price < 0 ) {
      return json( { error: 'Trip details are invalid.' }, 400 );
    }
    const vehicleParts = String( body.carModel ?? '' ).trim().split( /\s+/ ).filter( Boolean );
    const [ vehicleMake = null, ...vehicleRest ] = vehicleParts;
    const { data, error } = await auth.admin
      .from( 'trips' )
      .insert( {
        driver_id: driver.driver_id,
        user_id: auth.authUser.id,
        from_location: from,
        to_location: to,
        origin: from,
        destination: to,
        departure_time: departureTime,
        departure_date: departureDate,
        total_seats: seats,
        available_seats: seats,
        price_per_seat: price,
        status: 'published',
        allow_packages: Boolean( body.acceptsPackages ),
        package_slots_remaining: body.acceptsPackages
          ? body.packageCapacity === 'large' ? 3 : body.packageCapacity === 'medium' ? 2 : body.packageCapacity === 'small' ? 1 : 0
          : 0,
        vehicle_make: vehicleMake,
        vehicle_model: vehicleRest.length > 0 ? vehicleRest.join( ' ' ) : body.carModel ?? null,
        notes: body.note ?? null,
      } )
      .select( 'id, driver_id, origin, destination, departure_date, departure_time, available_seats, price_per_seat, status, allow_packages, package_slots_remaining, vehicle_make, vehicle_model, notes, created_at' )
      .single();
    if ( error ) {return json( { error: 'Internal server error' }, 500 );}
    return json( mapTripRow( data, await buildProfilePayload( auth.admin, auth.canonicalUser ) ) );
  }

  if ( request.method === 'POST' && tripRoute?.id && ( tripRoute.action === 'start' || tripRoute.action === 'complete' ) ) {
    const auth = await authenticateRequest( request );
    if ( 'error' in auth ) {return auth.error;}
    const { data: tripRow, error: tripErr } = await auth.admin
      .from( 'trips' )
      .select( 'id, driver_id, status' )
      .eq( 'id', tripRoute.id )
      .maybeSingle();
    if ( tripErr ) {return json( { error: 'Unable to verify trip.' }, 500 );}
    if ( !tripRow ) {return json( { error: 'Trip not found' }, 404 );}
    const driver = await getDriverForUser( auth.admin, auth.canonicalUser.id );
    const isOwner = Boolean( driver?.driver_id ) && String( tripRow.driver_id ) === String( driver.driver_id );
    const canManageTrips = hasPermission( resolveAccessRole( auth.canonicalUser.role ), 'rides:assign' );
    if ( !isOwner && !canManageTrips ) {
      return json( { error: 'Not authorized to transition this trip.' }, 403 );
    }
    const nextStatus = tripRoute.action === 'start' ? 'in-progress' : 'completed';
    if ( tripRoute.action === 'start' && !['published', 'in-progress'].includes( String( tripRow.status ) ) ) {
      return json( { error: 'Only open or booked trips can be started.' }, 409 );
    }
    if ( tripRoute.action === 'complete' && !['published', 'in-progress'].includes( String( tripRow.status ) ) ) {
      return json( { error: 'Only active trips can be completed.' }, 409 );
    }
    const { data: updated, error: updateErr } = await auth.admin
      .from( 'trips' )
      .update( { status: nextStatus, updated_at: new Date().toISOString() } )
      .eq( 'id', tripRoute.id )
      .select( 'id, driver_id, origin, destination, departure_date, departure_time, available_seats, price_per_seat, status, allow_packages, package_slots_remaining, vehicle_make, vehicle_model, notes, created_at' )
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
      .select( 'id, driver_id' )
      .eq( 'id', tripRoute.id )
      .maybeSingle();
    if ( tripOwnerErr ) {return json( { error: tripOwnerErr.message }, 500 );}
    if ( !tripOwner ) {return json( { error: 'Trip not found' }, 404 );}
    const driver = await getDriverForUser( auth.admin, auth.canonicalUser.id );
    const isOwner = Boolean( driver?.driver_id ) && String( tripOwner.driver_id ) === String( driver.driver_id );
    const canManageTrips = hasPermission( resolveAccessRole( auth.canonicalUser.role ), 'rides:assign' );
    if ( !isOwner && !canManageTrips ) {
      return json( { error: 'Not authorized to modify this trip.' }, 403 );
    }
    if ( isOwner && ( !driver || !isApprovedDriver( auth.canonicalUser, driver, Boolean( auth.authUser.email_confirmed_at ) ) ) ) {
      return json( { error: 'Driver approval is required before publishing rides' }, 403 );
    }
    if ( request.method === 'DELETE' ) {
      const { error } = await auth.admin
        .from( 'trips' )
        .update( { status: 'cancelled', deleted_at: new Date().toISOString() } )
        .eq( 'id', tripRoute.id )
        .eq( 'driver_id', tripOwner.driver_id );
      return error ? json( { error: 'Internal server error' }, 500 ) : json( { success: true } );
    }
    if ( request.method === 'POST' ) {
      const { error } = await auth.admin
        .from( 'trips' )
        .update( { status: 'published' } )
        .eq( 'id', tripRoute.id )
        .eq( 'driver_id', tripOwner.driver_id );
      return error ? json( { error: 'Internal server error' }, 500 ) : json( { success: true } );
    }
    const body = await request.json().catch( () => ( {} ) );
    const patch: Record<string, unknown> = {};
    if ( body.from ) {patch.from_location = body.from; patch.origin = body.from;}
    if ( body.to ) {patch.to_location = body.to; patch.destination = body.to;}
    if ( body.time ) {patch.departure_time = `${ body.time }:00`;}
    if ( body.date ) {patch.departure_date = body.date;}
    if ( typeof body.seats === 'number' ) {patch.available_seats = body.seats;}
    if ( typeof body.price === 'number' ) {patch.price_per_seat = body.price;}
    if ( typeof body.status === 'string' ) {
      patch.status = body.status === 'active' || body.status === 'open'
        ? 'published'
        : body.status === 'in_progress' ? 'in-progress' : body.status;
    }
    if ( typeof body.note === 'string' ) {patch.notes = body.note;}
    const { data, error } = await auth.admin
      .from( 'trips' )
      .update( patch )
      .eq( 'id', tripRoute.id )
      .eq( 'driver_id', tripOwner.driver_id )
      .select( 'id, driver_id, origin, destination, departure_date, departure_time, available_seats, price_per_seat, status, allow_packages, package_slots_remaining, vehicle_make, vehicle_model, notes, created_at' )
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
    .select( 'id, driver_id' )
    .eq( 'id', tripId )
    .maybeSingle();
  if ( tripError ) {return json( { error: 'Unable to verify trip access.' }, 500 );}
  if ( !trip ) {return json( { error: 'Trip not found.' }, 404 );}
  const driver = await getDriverForUser( auth.admin, auth.canonicalUser.id );
  const isTripOwner = Boolean( driver?.driver_id ) && String( driver.driver_id ) === String( trip.driver_id );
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
    .select( 'id, driver_id, status' )
    .eq( 'id', tripId )
    .maybeSingle();

  if ( fetchError ) {return json( { error: fetchError.message }, 500 );}
  if ( !trip ) {return json( { error: 'Trip not found' }, 404 );}
  const driver = await getDriverForUser( admin, canonicalUser.id );
  const isTripDriver = Boolean( driver?.driver_id ) && String( trip.driver_id ) === String( driver.driver_id );
  if ( !canCancelAny && !isTripDriver ) {return json( { error: 'Unauthorized' }, 403 );}
  if ( trip.status === 'cancelled' ) {return json( { error: 'Trip already cancelled' }, 409 );}
  if ( trip.status === 'completed' ) {return json( { error: 'Cannot cancel completed trip' }, 409 );}

  const { data: bookings, error: bookingsError } = await admin
    .from( 'bookings' )
    .select( 'booking_id, passenger_id, payment_status, booking_status' )
    .eq( 'trip_id', tripId )
    .in( 'booking_status', [ 'pending_payment', 'pending_driver', 'confirmed' ] );

  if ( bookingsError ) {return json( { error: bookingsError.message }, 500 );}

  const { data: cancelledTrip, error: tripUpdateError } = await admin
    .from( 'trips' )
    .update( { status: 'cancelled', deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() } )
    .eq( 'id', tripId )
    .eq( 'status', trip.status )
    .select( 'id' )
    .maybeSingle();

  if ( tripUpdateError ) {return json( { error: tripUpdateError.message }, 500 );}
  if ( !cancelledTrip ) {return json( { error: 'Trip state changed; reload and try again.' }, 409 );}

  const activeBookings = bookings ?? [];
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

    // Trigger idempotent refunds for any paid bookings when trip is cancelled
    for ( const booking of activeBookings as Array<Record<string, unknown>> ) {
      if ( booking.payment_status === 'paid' || booking.payment_status === 'held' ) {
        await Promise.resolve(
          admin.rpc( 'app_refund_booking_on_cancel', {
            p_booking_id: String( booking.booking_id ),
          } ),
        ).catch( () => undefined );
      }
    }

    await admin.from( 'notifications' ).insert(
      activeBookings.map( ( booking: Record<string, unknown> ) => ( {
        user_id: booking.passenger_id,
        type: 'trip_cancelled',
        title: 'Trip Cancelled',
        body: `Your trip has been cancelled by the driver. Reason: ${ reason }`,
        data: { bookingId: booking.booking_id, tripId },
      } ) ),
    );
  }

  return json( {
    ok: true,
    refundRequired: activeBookings.some( ( booking: Record<string, unknown> ) => booking.payment_status === 'paid' || booking.payment_status === 'succeeded' ),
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

  // Fallback for a driver viewing their own live trip by tripId or active trip
  let targetTripId = booking?.trip_id ? String( booking.trip_id ) : '';
  if ( !targetTripId ) {
    const driver = await getDriverForUser( auth.admin, auth.canonicalUser.id );
    if ( requestedId ) {
      targetTripId = requestedId;
    } else if ( driver?.driver_id ) {
      const { data: activeDriverTrip } = await auth.admin
        .from( 'trips' )
        .select( 'id' )
        .eq( 'driver_id', driver.driver_id )
        .in( 'status', [ 'in-progress', 'published' ] )
        .order( 'departure_date', { ascending: true } )
        .limit( 1 )
        .maybeSingle();
      if ( activeDriverTrip?.id ) {
        targetTripId = String( activeDriverTrip.id );
      }
    }
  }

  if ( !targetTripId ) {return json( { snapshot: null } );}

  const [ { data: trip }, { data: presence } ] = await Promise.all( [
    auth.admin
      .from( 'trips' )
      .select( 'id, driver_id, origin, destination, departure_date, departure_time, price_per_seat, status, vehicle_make, vehicle_model' )
      .eq( 'id', targetTripId )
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
    auth.admin.from( 'drivers' ).select( 'id, vehicle_id, rating' ).eq( 'id', driverId ).maybeSingle(),
    auth.admin.from( 'vehicles' ).select( '*' ).eq( 'driver_id', driverId ).order( 'created_at', { ascending: false } ).limit( 5 ),
    auth.admin.from( 'trips' ).select( 'id', { count: 'exact', head: true } ).eq( 'driver_id', driverId ),
  ] );

  const [ { data: driverUser }, { data: ratingsData } ] = await Promise.all( [
    auth.admin.from( 'profiles' ).select( 'id, full_name, phone, avatar_url, rating_as_driver' ).eq( 'id', driverId ).maybeSingle(),
    auth.admin.from( 'ratings' ).select( 'score' ).eq( 'driver_id', driverId ).limit( 100 ),
  ] );

  const ratingScores = ( Array.isArray( ratingsData ) ? ratingsData : [] )
    .map( ( r: Record<string, unknown> ) => Number( r.score ) )
    .filter( ( n ) => Number.isFinite( n ) && n > 0 );
  const avgRating = ratingScores.length > 0
    ? Number( ( ratingScores.reduce( ( a, b ) => a + b, 0 ) / ratingScores.length ).toFixed( 2 ) )
    : Number( driverRow?.rating ?? driverUser?.rating_as_driver ?? 0 );

  const vehiclesList = Array.isArray( vehicleRows ) ? vehicleRows : [];
  const primaryVehicle = vehiclesList.find( ( v: Record<string, unknown> ) => v.vehicle_id === driverRow?.vehicle_id ) ?? vehiclesList[ 0 ] ?? null;
  const fallbackModel = [ trip.vehicle_make, trip.vehicle_model ].filter( Boolean ).join( ' ' ).trim();
  const vehicleModel = primaryVehicle
    ? ( [ primaryVehicle.make, primaryVehicle.model ].filter( Boolean ).join( ' ' ).trim() || String( primaryVehicle.vehicle_type ?? 'Wasel Vehicle' ) )
    : ( fallbackModel || 'Assigned vehicle' );

  const fromCoord = cityCoord( trip.origin ?? 'Origin' );
  const toCoord = cityCoord( trip.destination ?? 'Destination' );
  const driverPosition = presence?.last_location?.lat && ( presence.last_location.lng ?? presence.last_location.lon )
    ? {
      lat: Number( presence.last_location.lat ),
      lng: Number( presence.last_location.lng ?? presence.last_location.lon ),
    }
    : fromCoord;

  const totalDistanceKm = Math.max( haversineKm( fromCoord, toCoord ), 1 );
  const remainingKm = haversineKm( driverPosition, toCoord );
  const progress = trip.status === 'completed'
    ? 100
    : Math.max( 0, Math.min( 99, Math.round( ( ( totalDistanceKm - remainingKm ) / totalDistanceKm ) * 100 ) ) );
  const timeLeftMinutes = trip.status === 'completed' ? 0 : Math.max( 1, Math.round( ( remainingKm / 65 ) * 60 ) );
  const shareRef = String( booking?.booking_id ?? trip.id );

  return json( {
    snapshot: {
      bookingId: booking?.booking_id ? String( booking.booking_id ) : null,
      tripId: String( trip.id ),
      status: trip.status === 'completed' ? 'completed' : trip.status === 'in-progress' ? 'en_route' : 'en_route_to_pickup',
      from: String( trip.origin ?? 'Origin' ),
      fromCoord,
      to: String( trip.destination ?? 'Destination' ),
      toCoord,
      driver: {
        id: driverId,
        name: String( driverUser?.full_name ?? 'Wasel Driver' ),
        rating: avgRating,
        trips: driverTripCount ?? 0,
        img: String( driverUser?.avatar_url ?? '' ),
        phone: String( driverUser?.phone ?? '' ),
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
        { label: String( trip.origin ?? 'Origin' ), coord: fromCoord },
        { label: String( trip.destination ?? 'Destination' ), coord: toCoord },
      ],
      heartbeatAt: presence?.last_heartbeat_at ?? null,
      telemetryFresh: Boolean( presence?.last_heartbeat_at ),
    },
  } );
}
