import {
  json,
  authenticateRequest,
  consumeRateLimit,
  parseEntityRoute,
  sanitizePlainText,
  hasWorkerAccess,
  getAdminClient,
} from './shared.ts';
import { hasPermission, resolveAccessRole } from '../_shared/rbac.ts';
import { dispatchPushToUser } from '../_shared/expo-push.ts';

const ALLOWED_ITEM_TYPES = new Set([ 'ride', 'package' ]);
const ALLOWED_PATTERNS = new Set([ 'once', 'daily', 'weekdays', 'weekly' ]);
const ALLOWED_SCHEDULE_STATUSES = new Set([ 'scheduled', 'active', 'matched', 'completed', 'cancelled' ]);

function mapScheduleRow( row: Record<string, unknown> ) {
  return {
    id: String( row.id ?? '' ),
    user_id: String( row.user_id ?? '' ),
    item_type: String( row.item_type ?? 'ride' ),
    status: String( row.status ?? 'scheduled' ),
    pickup_location: String( row.pickup_location ?? '' ),
    pickup_lat: row.pickup_lat !== null && row.pickup_lat !== undefined ? Number( row.pickup_lat ) : undefined,
    pickup_lng: row.pickup_lng !== null && row.pickup_lng !== undefined ? Number( row.pickup_lng ) : undefined,
    dropoff_location: row.dropoff_location ? String( row.dropoff_location ) : undefined,
    dropoff_lat: row.dropoff_lat !== null && row.dropoff_lat !== undefined ? Number( row.dropoff_lat ) : undefined,
    dropoff_lng: row.dropoff_lng !== null && row.dropoff_lng !== undefined ? Number( row.dropoff_lng ) : undefined,
    scheduled_at: String( row.scheduled_at ?? '' ),
    recurring_pattern: String( row.recurring_pattern ?? 'once' ),
    notes: row.notes ? String( row.notes ) : undefined,
    contact_name: row.contact_name ? String( row.contact_name ) : undefined,
    contact_phone: row.contact_phone ? String( row.contact_phone ) : undefined,
    estimated_price: row.estimated_price !== null && row.estimated_price !== undefined ? Number( row.estimated_price ) : undefined,
    created_at: String( row.created_at ?? '' ),
  };
}

export async function handleScheduledPickupsRequest( request: Request, path: string ) {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) {return auth.error;}

  const route = parseEntityRoute( path, 'scheduled-pickups' );

  // GET /scheduled-pickups
  if ( request.method === 'GET' && path === '/scheduled-pickups' ) {
    const { data, error } = await auth.admin
      .from( 'scheduled_pickups' )
      .select( '*' )
      .eq( 'user_id', auth.canonicalUser.id )
      .order( 'scheduled_at', { ascending: true } )
      .limit( 100 );

    if ( error ) {return json( { error: 'Unable to load scheduled rides.' }, 500 );}
    return json( { items: ( Array.isArray( data ) ? data : [] ).map( mapScheduleRow ) } );
  }

  // POST /scheduled-pickups
  if ( request.method === 'POST' && path === '/scheduled-pickups' ) {
    const body = await request.json().catch( () => null );
    if ( !body || typeof body !== 'object' || Array.isArray( body ) ) {
      return json( { error: 'A valid scheduled pickup payload is required.' }, 400 );
    }
    const raw = body as Record<string, unknown>;
    const pickupLocation = sanitizePlainText( raw.pickup_location ?? raw.pickupLocation ?? raw.pickupAddress ?? '', 200 );
    const dropoffLocation = sanitizePlainText( raw.dropoff_location ?? raw.dropoffLocation ?? raw.dropoffAddress ?? '', 200 ) || null;
    const rawWhen = String( raw.scheduled_at ?? raw.scheduledAt ?? raw.scheduledTime ?? '' ).trim();
    const parsedDate = new Date( rawWhen );
    if ( !pickupLocation || !rawWhen || Number.isNaN( parsedDate.getTime() ) ) {
      return json( { error: 'pickup_location and a valid scheduled_at ISO timestamp are required.' }, 400 );
    }

    const toCoord = ( val: unknown, min: number, max: number ): number | null => {
      if ( val === undefined || val === null || val === '' ) {return null;}
      const num = Number( val );
      return Number.isFinite( num ) && num >= min && num <= max ? num : null;
    };

    const itemType = ALLOWED_ITEM_TYPES.has( String( raw.item_type ?? 'ride' ) ) ? String( raw.item_type ?? 'ride' ) : 'ride';
    const pattern = ALLOWED_PATTERNS.has( String( raw.recurring_pattern ?? 'once' ) ) ? String( raw.recurring_pattern ?? 'once' ) : 'once';

    const { data, error } = await auth.admin
      .from( 'scheduled_pickups' )
      .insert( {
        user_id: auth.canonicalUser.id,
        item_type: itemType,
        status: 'scheduled',
        pickup_location: pickupLocation,
        pickup_lat: toCoord( raw.pickup_lat ?? raw.pickupLat, -90, 90 ),
        pickup_lng: toCoord( raw.pickup_lng ?? raw.pickupLng, -180, 180 ),
        dropoff_location: dropoffLocation,
        dropoff_lat: toCoord( raw.dropoff_lat ?? raw.dropoffLat, -90, 90 ),
        dropoff_lng: toCoord( raw.dropoff_lng ?? raw.dropoffLng, -180, 180 ),
        scheduled_at: parsedDate.toISOString(),
        recurring_pattern: pattern,
        notes: sanitizePlainText( raw.notes ?? raw.note ?? '', 400 ) || null,
        contact_name: sanitizePlainText( raw.contact_name ?? '', 100 ) || null,
        contact_phone: sanitizePlainText( raw.contact_phone ?? '', 30 ) || null,
      } )
      .select( '*' )
      .single();

    if ( error || !data ) {return json( { error: 'Unable to save scheduled pickup.' }, 500 );}
    const mapped = mapScheduleRow( data );
    return json( { ...mapped, item: mapped }, 201 );
  }

  // PATCH /scheduled-pickups/:id
  if ( request.method === 'PATCH' && route?.id ) {
    const { data: existing, error: fetchErr } = await auth.admin
      .from( 'scheduled_pickups' )
      .select( 'id, user_id' )
      .eq( 'id', route.id )
      .maybeSingle();
    if ( fetchErr ) {return json( { error: 'Unable to load scheduled pickup.' }, 500 );}
    if ( !existing ) {return json( { error: 'Scheduled pickup not found.' }, 404 );}
    const canManage = hasPermission( resolveAccessRole( auth.canonicalUser.role ), 'rides:assign' );
    if ( existing.user_id !== auth.canonicalUser.id && !canManage ) {
      return json( { error: 'Not authorized to update this scheduled pickup.' }, 403 );
    }

    const body = await request.json().catch( () => ( {} ) ) as Record<string, unknown>;
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if ( typeof body.status === 'string' && ALLOWED_SCHEDULE_STATUSES.has( body.status ) ) {
      patch.status = body.status;
    }
    if ( typeof body.notes === 'string' ) {
      patch.notes = sanitizePlainText( body.notes, 400 ) || null;
    }

    const { data, error } = await auth.admin
      .from( 'scheduled_pickups' )
      .update( patch )
      .eq( 'id', route.id )
      .select( '*' )
      .single();
    if ( error || !data ) {return json( { error: 'Unable to update scheduled pickup.' }, 500 );}
    return json( mapScheduleRow( data ) );
  }

  // DELETE /scheduled-pickups/:id
  if ( request.method === 'DELETE' && route?.id ) {
    const { data: existing } = await auth.admin
      .from( 'scheduled_pickups' )
      .select( 'id, user_id' )
      .eq( 'id', route.id )
      .maybeSingle();
    if ( !existing ) {return json( { error: 'Scheduled pickup not found.' }, 404 );}
    const canManage = hasPermission( resolveAccessRole( auth.canonicalUser.role ), 'rides:assign' );
    if ( existing.user_id !== auth.canonicalUser.id && !canManage ) {
      return json( { error: 'Not authorized to delete this scheduled pickup.' }, 403 );
    }
    const { error } = await auth.admin.from( 'scheduled_pickups' ).delete().eq( 'id', route.id );
    if ( error ) {return json( { error: 'Unable to delete scheduled pickup.' }, 500 );}
    return json( { deleted: true, id: route.id } );
  }

  return undefined;
}

export async function handleSafetyContactsRequest( request: Request, path: string ) {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) {return auth.error;}

  const route = parseEntityRoute( path, 'safety' );

  // GET /safety/contacts
  if ( request.method === 'GET' && path === '/safety/contacts' ) {
    const { data, error } = await auth.admin
      .from( 'emergency_contacts' )
      .select( 'id, user_id, name, phone, relationship, created_at' )
      .eq( 'user_id', auth.canonicalUser.id )
      .order( 'created_at', { ascending: true } );
    if ( error ) {return json( { error: 'Unable to load emergency contacts.' }, 500 );}
    return json( { contacts: Array.isArray( data ) ? data : [] } );
  }

  // POST /safety/contacts
  if ( request.method === 'POST' && path === '/safety/contacts' ) {
    const body = await request.json().catch( () => null );
    if ( !body || typeof body !== 'object' || Array.isArray( body ) ) {
      return json( { error: 'Invalid contact payload.' }, 400 );
    }
    const raw = body as Record<string, unknown>;
    const name = sanitizePlainText( raw.name ?? '', 80 );
    const phone = String( raw.phone ?? '' ).replace( /[^\d+]/g, '' ).slice( 0, 24 );
    const relationship = sanitizePlainText( raw.relationship ?? 'Family', 40 ) || 'Family';

    if ( !name || phone.length < 7 ) {
      return json( { error: 'Valid contact name and phone number are required.' }, 400 );
    }

    const { count } = await auth.admin
      .from( 'emergency_contacts' )
      .select( 'id', { count: 'exact', head: true } )
      .eq( 'user_id', auth.canonicalUser.id );
    if ( ( count ?? 0 ) >= 5 ) {
      return json( { error: 'You can add up to 5 trusted contacts.' }, 409 );
    }

    const { data, error } = await auth.admin
      .from( 'emergency_contacts' )
      .insert( {
        user_id: auth.canonicalUser.id,
        name,
        phone,
        relationship,
      } )
      .select( 'id, user_id, name, phone, relationship, created_at' )
      .single();

    if ( error || !data ) {return json( { error: 'Unable to save emergency contact.' }, 500 );}
    return json( { contact: data }, 201 );
  }

  // DELETE /safety/contacts/:id
  if ( request.method === 'DELETE' && path.startsWith( '/safety/contacts/' ) ) {
    const contactId = decodeURIComponent( path.split( '/' )[ 3 ] ?? route?.action ?? '' ).trim();
    if ( !contactId ) {return json( { error: 'Contact id is required.' }, 400 );}

    const { data: existing } = await auth.admin
      .from( 'emergency_contacts' )
      .select( 'id, user_id' )
      .eq( 'id', contactId )
      .maybeSingle();
    if ( !existing ) {return json( { error: 'Contact not found.' }, 404 );}
    if ( existing.user_id !== auth.canonicalUser.id ) {
      return json( { error: 'Not authorized to remove this contact.' }, 403 );
    }

    const { error } = await auth.admin.from( 'emergency_contacts' ).delete().eq( 'id', contactId );
    if ( error ) {return json( { error: 'Unable to remove emergency contact.' }, 500 );}
    return json( { deleted: true, id: contactId } );
  }

  return undefined;
}

export async function handleSosDispatch( request: Request ) {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) {return auth.error;}

  const limited = await consumeRateLimit( auth.admin, `safety-sos:${ auth.canonicalUser.id }`, 5, {
    windowSeconds: 300,
    failClosed: true,
  } );
  if ( limited ) {return limited;}

  const body = await request.json().catch( () => ( {} ) ) as Record<string, unknown>;
  const tripId = typeof body.tripId === 'string' && body.tripId.trim() ? body.tripId.trim() : null;
  const lat = Number( body.lat );
  const lng = Number( body.lng );
  const hasCoords = Number.isFinite( lat ) && Number.isFinite( lng ) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
  const locationWkt = hasCoords ? `SRID=4326;POINT(${ lng } ${ lat })` : null;
  const description = sanitizePlainText(
    body.description ?? 'SOS emergency alert triggered by user from mobile/web safety console',
    500,
  );

  const { data: incident, error } = await auth.admin
    .from( 'safety_incidents' )
    .insert( {
      reported_by: auth.canonicalUser.id,
      trip_id: tripId,
      type: 'sos_emergency',
      severity: 'critical',
      description,
      location: locationWkt,
      status: 'pending',
    } )
    .select( 'id, status, created_at' )
    .single();

  if ( error || !incident ) {
    return json( { error: 'Unable to dispatch SOS alert.' }, 500 );
  }

  // Queue SMS alerts to trusted contacts if saved in database
  const { data: contacts } = await auth.admin
    .from( 'emergency_contacts' )
    .select( 'name, phone' )
    .eq( 'user_id', auth.canonicalUser.id );

  const contactList = Array.isArray( contacts ) ? contacts : [];
  if ( contactList.length > 0 ) {
    const mapUrl = hasCoords ? `https://maps.google.com/?q=${ lat },${ lng }` : 'Location unavailable';
    const senderName = String( auth.canonicalUser.full_name ?? 'Wasel user' );
    const smsText = `WASEL SOS ALERT: ${ senderName } triggered an emergency alert. Track location: ${ mapUrl }`;

    await auth.admin.from( 'communication_deliveries' ).insert(
      contactList.map( ( c: Record<string, unknown> ) => ( {
        user_id: auth.canonicalUser.id,
        channel: 'sms',
        delivery_status: 'queued',
        destination: String( c.phone ),
        subject: 'Wasel Emergency SOS Alert',
        payload: { body: smsText, incident_id: incident.id, contact_name: c.name },
      } ) ),
    );
  }

  return json( {
    incidentId: String( incident.id ),
    status: String( incident.status ),
    notifiedContactsCount: contactList.length,
    createdAt: incident.created_at,
  }, 201 );
}

/**
 * Internal worker endpoint: POST /scheduled-pickups/dispatch
 * Called by pg_cron every minute to process due scheduled pickups.
 * Requires x-communication-worker-secret header.
 *
 * For each pickup where scheduled_at <= NOW() and status = 'scheduled':
 *  1. Updates status to 'active'
 *  2. Pushes a reminder notification to the user's phone
 */
export async function handleDispatchScheduledPickups( request: Request ) {
  if ( !hasWorkerAccess( request ) ) {
    return json( { error: 'Unauthorized' }, 401 );
  }

  const admin = getAdminClient();
  const now = new Date().toISOString();

  const { data: duePickups, error } = await admin
    .from( 'scheduled_pickups' )
    .select( 'id, user_id, pickup_location, dropoff_location, scheduled_at, item_type, recurring_pattern' )
    .eq( 'status', 'scheduled' )
    .lte( 'scheduled_at', now )
    .limit( 50 );

  if ( error ) {
    console.error( '[dispatch-pickups] fetch failed', error );
    return json( { error: 'Failed to query scheduled pickups' }, 500 );
  }

  const pickups = Array.isArray( duePickups ) ? duePickups : [];
  if ( pickups.length === 0 ) {
    return json( { dispatched: 0 } );
  }

  const ids = pickups.map( ( p: Record<string, unknown> ) => String( p.id ) );

  // Mark all as active atomically
  const { error: updateErr } = await admin
    .from( 'scheduled_pickups' )
    .update( { status: 'active', updated_at: now } )
    .in( 'id', ids );

  if ( updateErr ) {
    console.error( '[dispatch-pickups] status update failed', updateErr );
    return json( { error: 'Failed to update pickup statuses' }, 500 );
  }

  // Fire-and-forget push per user
  await Promise.allSettled(
    pickups.map( async ( p: Record<string, unknown> ) => {
      const userId = String( p.user_id );
      const pickup = String( p.pickup_location );
      const dropoff = p.dropoff_location ? ` → ${ String( p.dropoff_location ) }` : '';
      await dispatchPushToUser( admin as never, userId, {
        title: '🚗 موعد رحلتك المجدولة',
        body: `${ pickup }${ dropoff }`,
        data: { type: 'scheduled_pickup', pickupId: String( p.id ) },
        sound: 'default',
        priority: 'high',
      } );
    } ),
  );

  return json( { dispatched: pickups.length } );
}
