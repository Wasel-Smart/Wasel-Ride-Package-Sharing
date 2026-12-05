import {
  json,
  authenticateRequest,
  consumeRateLimit,
  getAdminClient,
  sanitizePlainText,
} from './shared.ts';
import { toNumber } from '../_shared/pricing.ts';

const ALLOWED_SEAT_PREFERENCES = new Set([ 'window', 'aisle', 'front-zone' ]);
const ALLOWED_SCHEDULE_MODES = new Set([ 'depart-now', 'schedule-later' ]);

function mapBusRouteRow( row: Record<string, unknown> ) {
  const payload = ( row.payload && typeof row.payload === 'object' ? row.payload : {} ) as Record<string, unknown>;
  const routeId = String( row.route_id ?? payload.id ?? '' );
  return {
    ...payload,
    id: routeId,
    route_id: routeId,
    from: String( row.from_city ?? payload.from ?? '' ),
    to: String( row.to_city ?? payload.to ?? '' ),
    dep: String( row.departs ?? payload.dep ?? '' ),
    arr: String( row.arrives ?? payload.arr ?? '' ),
    price: toNumber( row.price ?? payload.price, 0 ),
    seats: toNumber( row.seats ?? payload.seats, 0 ),
    company: String( row.company ?? payload.company ?? 'JETT' ),
    departureTimes: Array.isArray( payload.departureTimes ) && payload.departureTimes.length > 0
      ? payload.departureTimes
      : [ String( row.departs ?? '08:00' ) ],
    isActive: row.is_active !== false,
  };
}

function buildTicketCode( bookingId: string ): string {
  return `BUS-${ bookingId.replace( /[^a-zA-Z0-9]/g, '' ).slice( -8 ).toUpperCase() }`;
}

export async function handleBusRequest( request: Request, path: string ) {
  const url = new URL( request.url );

  // GET /bus/routes — public/authenticated official bus schedule query
  if ( request.method === 'GET' && path === '/bus/routes' ) {
    const admin = getAdminClient();
    let query = admin
      .from( 'bus_routes' )
      .select( 'route_id, from_city, to_city, price, seats, company, departs, arrives, payload, is_active' )
      .eq( 'is_active', true );

    const from = url.searchParams.get( 'from' )?.trim();
    const to = url.searchParams.get( 'to' )?.trim();
    const company = url.searchParams.get( 'company' )?.trim();
    const escapeLike = ( s: string ) => s.replace( /[%_\\]/g, '\\$&' );

    if ( from ) {query = query.ilike( 'from_city', `%${ escapeLike( from ) }%` );}
    if ( to ) {query = query.ilike( 'to_city', `%${ escapeLike( to ) }%` );}
    if ( company ) {query = query.ilike( 'company', `%${ escapeLike( company ) }%` );}

    const { data, error } = await query.order( 'departs', { ascending: true } );
    if ( error ) {
      return json( { error: 'Bus routes are temporarily unavailable.' }, 503 );
    }

    const routes = ( Array.isArray( data ) ? data : [] ).map( mapBusRouteRow );
    return json( { routes, count: routes.length } );
  }

  // Authenticated endpoints below
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) {return auth.error;}

  // GET /bus/bookings — caller's bus tickets
  if ( request.method === 'GET' && path === '/bus/bookings' ) {
    const [ busTableRes, rideBusRes ] = await Promise.all( [
      auth.admin
        .from( 'bus_bookings' )
        .select( '*' )
        .eq( 'user_id', auth.canonicalUser.id )
        .order( 'created_at', { ascending: false } )
        .limit( 100 ),
      auth.admin
        .from( 'bookings' )
        .select( '*' )
        .eq( 'passenger_id', auth.canonicalUser.id )
        .eq( 'service_type', 'bus' )
        .order( 'created_at', { ascending: false } )
        .limit( 50 ),
    ] );

    if ( busTableRes.error && rideBusRes.error ) {
      return json( { error: 'Unable to load bus bookings.' }, 500 );
    }

    const directBus = ( Array.isArray( busTableRes.data ) ? busTableRes.data : [] ).map( ( row: Record<string, unknown> ) => ( {
      id: String( row.booking_id ?? '' ),
      bookingId: String( row.booking_id ?? '' ),
      routeId: String( row.route_id ?? '' ),
      from: String( row.from_city ?? '' ),
      to: String( row.to_city ?? '' ),
      scheduleDate: String( row.schedule_date ?? '' ),
      departureTime: String( row.departure_time ?? '' ),
      seats: toNumber( row.seats, 1 ),
      seatPreference: String( row.seat_preference ?? 'window' ),
      scheduleMode: String( row.schedule_mode ?? 'schedule-later' ),
      totalPrice: toNumber( row.total_price, 0 ),
      ticketCode: String( row.ticket_code ?? buildTicketCode( String( row.booking_id ?? '' ) ) ),
      status: String( row.status ?? 'confirmed' ),
      paymentStatus: String( row.payment_status ?? 'unpaid' ),
      createdAt: String( row.created_at ?? '' ),
    } ) );

    const linkedBus = ( Array.isArray( rideBusRes.data ) ? rideBusRes.data : [] ).map( ( row: Record<string, unknown> ) => ( {
      id: String( row.booking_id ?? '' ),
      bookingId: String( row.booking_id ?? '' ),
      routeId: String( row.trip_id ?? '' ),
      from: '',
      to: '',
      scheduleDate: String( row.schedule_date ?? '' ),
      departureTime: String( row.departure_time ?? '' ),
      seats: toNumber( row.seats_requested ?? row.seat_number, 1 ),
      seatPreference: String( row.seat_preference ?? 'window' ),
      scheduleMode: String( row.schedule_mode ?? 'schedule-later' ),
      totalPrice: toNumber( row.amount, 0 ),
      ticketCode: buildTicketCode( String( row.booking_id ?? '' ) ),
      status: String( row.booking_status ?? 'confirmed' ),
      paymentStatus: String( row.payment_status ?? 'unpaid' ),
      createdAt: String( row.created_at ?? '' ),
    } ) );

    return json( { bookings: [ ...directBus, ...linkedBus ] } );
  }

  // POST /bus/bookings — server-priced ticket reservation on official bus routes
  if ( request.method === 'POST' && path === '/bus/bookings' ) {
    const limited = await consumeRateLimit( auth.admin, `bus-booking:${ auth.canonicalUser.id }`, 10, {
      windowSeconds: 3600,
      failClosed: true,
    } );
    if ( limited ) {return limited;}

    const body = await request.json().catch( () => null );
    if ( !body || typeof body !== 'object' || Array.isArray( body ) ) {
      return json( { error: 'A valid bus booking payload is required.' }, 400 );
    }
    const raw = body as Record<string, unknown>;
    const routeId = sanitizePlainText( raw.routeId ?? raw.route_id ?? '', 120 );
    const seats = Number( raw.seats ?? raw.seatsRequested ?? 1 );
    const scheduleDate = sanitizePlainText( raw.travelDate ?? raw.scheduleDate ?? raw.date ?? new Date().toISOString().slice( 0, 10 ), 20 );
    const departureTime = sanitizePlainText( raw.departureTime ?? raw.dep ?? '', 20 );
    const seatPref = String( raw.seatPreference ?? 'window' );
    const schedMode = String( raw.scheduleMode ?? 'schedule-later' );

    if ( !routeId ) {
      return json( { error: 'routeId is required.' }, 400 );
    }
    if ( !Number.isInteger( seats ) || seats < 1 || seats > 8 ) {
      return json( { error: 'seats must be an integer between 1 and 8.' }, 400 );
    }
    if ( !/^\d{4}-\d{2}-\d{2}$/.test( scheduleDate ) ) {
      return json( { error: 'scheduleDate must be YYYY-MM-DD.' }, 400 );
    }

    const { data: routeRow, error: routeErr } = await auth.admin
      .from( 'bus_routes' )
      .select( '*' )
      .eq( 'route_id', routeId )
      .eq( 'is_active', true )
      .maybeSingle();

    if ( routeErr ) {return json( { error: 'Unable to look up bus route.' }, 500 );}
    if ( !routeRow ) {return json( { error: 'Bus route not found or inactive.' }, 404 );}

    const unitPrice = toNumber( routeRow.price, 0 );
    const totalPrice = Number( ( unitPrice * seats ).toFixed( 2 ) );
    const bookingId = crypto.randomUUID();
    const ticketCode = buildTicketCode( bookingId );
    const payloadMeta = ( routeRow.payload && typeof routeRow.payload === 'object' ? routeRow.payload : {} ) as Record<string, unknown>;

    const { data: created, error: insertErr } = await auth.admin
      .from( 'bus_bookings' )
      .insert( {
        booking_id: bookingId,
        user_id: auth.canonicalUser.id,
        route_id: routeId,
        from_city: String( routeRow.from_city ),
        to_city: String( routeRow.to_city ),
        schedule_date: scheduleDate,
        departure_time: departureTime || String( routeRow.departs ?? '08:00' ),
        seats,
        seat_preference: ALLOWED_SEAT_PREFERENCES.has( seatPref ) ? seatPref : 'window',
        schedule_mode: ALLOWED_SCHEDULE_MODES.has( schedMode ) ? schedMode : 'schedule-later',
        total_price: totalPrice,
        ticket_code: ticketCode,
        status: 'confirmed',
        payment_status: 'unpaid',
        pickup_stop: payloadMeta.pickupPoint ? String( payloadMeta.pickupPoint ) : String( routeRow.from_city ),
        dropoff_stop: payloadMeta.dropoffPoint ? String( payloadMeta.dropoffPoint ) : String( routeRow.to_city ),
      } )
      .select( '*' )
      .single();

    if ( insertErr || !created ) {
      return json( { error: 'Unable to reserve bus seats.' }, 500 );
    }

    return json( {
      booking: {
        id: String( created.booking_id ),
        bookingId: String( created.booking_id ),
        routeId: String( created.route_id ),
        from: String( created.from_city ),
        to: String( created.to_city ),
        scheduleDate: String( created.schedule_date ),
        departureTime: String( created.departure_time ),
        seats: toNumber( created.seats, seats ),
        totalPrice: toNumber( created.total_price, totalPrice ),
        ticketCode: String( created.ticket_code ),
        status: String( created.status ),
      },
      bookingId: String( created.booking_id ),
      ticketCode: String( created.ticket_code ),
    }, 201 );
  }

  return undefined;
}
