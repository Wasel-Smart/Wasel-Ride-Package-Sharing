import {
  json,
  authenticateRequest,
  ensureDriverForUser,
  getAdminClient,
  getDriverForUser,
  parseEntityRoute,
  sanitizePlainText,
} from './shared.ts';
import { hasPermission, resolveAccessRole } from '../_shared/rbac.ts';
import { toNumber } from '../_shared/pricing.ts';

const ALLOWED_REGISTRATION_STATUSES = new Set([ 'pending', 'approved', 'rejected', 'suspended' ]);

function mapVehicleRow( row: Record<string, unknown> ) {
  const plate = String( row.plate_number ?? '' );
  return {
    id: String( row.vehicle_id ?? row.id ?? '' ),
    vehicle_id: String( row.vehicle_id ?? row.id ?? '' ),
    driver_id: String( row.driver_id ?? '' ),
    vehicle_type: String( row.vehicle_type ?? 'Sedan' ),
    plate_number: plate,
    plate,
    capacity: toNumber( row.capacity, 4 ),
    registration_status: String( row.registration_status ?? 'pending' ),
    make: row.make ? String( row.make ) : null,
    model: row.model ? String( row.model ) : null,
    year: row.year !== null && row.year !== undefined ? toNumber( row.year, new Date().getFullYear() ) : null,
    color: row.color ? String( row.color ) : null,
    is_active: row.is_active !== false,
    created_at: String( row.created_at ?? new Date().toISOString() ),
    updated_at: String( row.updated_at ?? new Date().toISOString() ),
  };
}

function validateVehiclePayload( body: Record<string, unknown>, isPartial: boolean ) {
  const errors: string[] = [];

  const hasType = body.vehicle_type !== undefined;
  const vehicleType = sanitizePlainText( body.vehicle_type ?? '', 40 );
  if ( !isPartial || hasType ) {
    if ( vehicleType.length < 2 ) {
      errors.push( 'vehicle_type must be at least 2 characters.' );
    }
  }

  const hasPlate = body.plate_number !== undefined;
  const plateNumber = sanitizePlainText( body.plate_number ?? '', 24 ).toUpperCase();
  if ( !isPartial || hasPlate ) {
    if ( plateNumber.length < 2 ) {
      errors.push( 'plate_number must be at least 2 characters.' );
    }
  }

  const hasCapacity = body.capacity !== undefined;
  const capacityNum = Number( body.capacity );
  if ( !isPartial || hasCapacity ) {
    if ( !Number.isInteger( capacityNum ) || capacityNum < 1 || capacityNum > 50 ) {
      errors.push( 'capacity must be an integer between 1 and 50.' );
    }
  }

  let yearNum: number | null = null;
  if ( body.year !== undefined && body.year !== null && body.year !== '' ) {
    yearNum = Number( body.year );
    const maxYear = new Date().getFullYear() + 1;
    if ( !Number.isInteger( yearNum ) || yearNum < 1990 || yearNum > maxYear ) {
      errors.push( `year must be between 1990 and ${ maxYear }.` );
    }
  }

  return {
    errors,
    vehicleType,
    plateNumber,
    capacity: capacityNum,
    make: body.make !== undefined ? sanitizePlainText( body.make, 40 ) || null : undefined,
    model: body.model !== undefined ? sanitizePlainText( body.model, 60 ) || null : undefined,
    year: yearNum,
    color: body.color !== undefined ? sanitizePlainText( body.color, 30 ) || null : undefined,
  };
}

export async function handleVehicleRequest( request: Request, path: string ) {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) {return auth.error;}

  const role = resolveAccessRole( auth.canonicalUser.role );
  const canManageVehicles = hasPermission( role, 'drivers:verify' ) || hasPermission( role, 'users:write' );
  const route = parseEntityRoute( path, 'vehicles' );

  // GET /vehicles — list authenticated caller's vehicles
  if ( request.method === 'GET' && path === '/vehicles' ) {
    const driver = await getDriverForUser( auth.admin, auth.canonicalUser.id );
    if ( !driver?.driver_id ) {
      return json( { vehicles: [] } );
    }
    const { data, error } = await auth.admin
      .from( 'vehicles' )
      .select( '*' )
      .eq( 'driver_id', driver.driver_id )
      .order( 'created_at', { ascending: false } );
    if ( error ) {
      return json( { error: 'Unable to load vehicles.' }, 500 );
    }
    return json( {
      vehicles: ( Array.isArray( data ) ? data : [] ).map( mapVehicleRow ),
    } );
  }

  // GET /vehicles/:id — inspect a single vehicle (IDOR-guarded)
  if ( request.method === 'GET' && route?.id ) {
    const { data, error } = await auth.admin
      .from( 'vehicles' )
      .select( '*' )
      .eq( 'vehicle_id', route.id )
      .maybeSingle();
    if ( error ) {return json( { error: 'Unable to load vehicle.' }, 500 );}
    if ( !data ) {return json( { error: 'Vehicle not found.' }, 404 );}

    const driver = await getDriverForUser( auth.admin, auth.canonicalUser.id );
    const isOwner = Boolean( driver?.driver_id ) && String( driver.driver_id ) === String( data.driver_id );
    if ( !isOwner && !canManageVehicles ) {
      return json( { error: 'Not authorized to view this vehicle.' }, 403 );
    }
    return json( mapVehicleRow( data ) );
  }

  // POST /vehicles — create a vehicle for the caller's canonical driver record
  if ( request.method === 'POST' && path === '/vehicles' ) {
    const body = await request.json().catch( () => null );
    if ( !body || typeof body !== 'object' || Array.isArray( body ) ) {
      return json( { error: 'A valid JSON vehicle payload is required.' }, 400 );
    }

    const parsed = validateVehiclePayload( body as Record<string, unknown>, false );
    if ( parsed.errors.length > 0 ) {
      return json( { error: parsed.errors[ 0 ], details: parsed.errors }, 400 );
    }

    // Never trust client-supplied driver_id for non-staff callers.
    const driver = await ensureDriverForUser( auth.admin, auth.canonicalUser );
    if ( !driver?.driver_id ) {
      return json( { error: 'Unable to resolve driver profile for vehicle registration.' }, 400 );
    }

    // Check duplicate plate number cleanly before insert
    const { data: existingPlate } = await auth.admin
      .from( 'vehicles' )
      .select( 'vehicle_id' )
      .eq( 'plate_number', parsed.plateNumber )
      .maybeSingle();
    if ( existingPlate ) {
      return json( { error: 'A vehicle with this plate number is already registered.', code: 'DUPLICATE_PLATE' }, 409 );
    }

    const insertRow: Record<string, unknown> = {
      driver_id: driver.driver_id,
      vehicle_type: parsed.vehicleType,
      plate_number: parsed.plateNumber,
      capacity: parsed.capacity,
      // Non-staff registrations always start as 'pending'; never allow client self-approval.
      registration_status:
        canManageVehicles && typeof ( body as Record<string, unknown> ).registration_status === 'string' &&
          ALLOWED_REGISTRATION_STATUSES.has( String( ( body as Record<string, unknown> ).registration_status ) )
          ? String( ( body as Record<string, unknown> ).registration_status )
          : 'pending',
    };
    if ( parsed.make !== undefined ) {insertRow.make = parsed.make;}
    if ( parsed.model !== undefined ) {insertRow.model = parsed.model;}
    if ( parsed.year !== null ) {insertRow.year = parsed.year;}
    if ( parsed.color !== undefined ) {insertRow.color = parsed.color;}

    const { data: created, error } = await auth.admin
      .from( 'vehicles' )
      .insert( insertRow )
      .select( '*' )
      .single();
    if ( error || !created ) {
      return json( { error: 'Unable to register vehicle.' }, 500 );
    }

    // Link primary vehicle on drivers table when unset so SQL joins see it immediately
    if ( !driver.vehicle_id ) {
      await auth.admin
        .from( 'drivers' )
        .update( { vehicle_id: created.vehicle_id, updated_at: new Date().toISOString() } )
        .eq( 'driver_id', driver.driver_id );
    }

    const mapped = mapVehicleRow( created );
    return json( { ...mapped, vehicle: mapped }, 201 );
  }

  // PATCH / PUT /vehicles/:id
  if ( ( request.method === 'PATCH' || request.method === 'PUT' ) && route?.id ) {
    const { data: existing, error: fetchErr } = await auth.admin
      .from( 'vehicles' )
      .select( '*' )
      .eq( 'vehicle_id', route.id )
      .maybeSingle();
    if ( fetchErr ) {return json( { error: 'Unable to load vehicle.' }, 500 );}
    if ( !existing ) {return json( { error: 'Vehicle not found.' }, 404 );}

    const driver = await getDriverForUser( auth.admin, auth.canonicalUser.id );
    const isOwner = Boolean( driver?.driver_id ) && String( driver.driver_id ) === String( existing.driver_id );
    if ( !isOwner && !canManageVehicles ) {
      return json( { error: 'Not authorized to update this vehicle.' }, 403 );
    }

    const body = await request.json().catch( () => null );
    if ( !body || typeof body !== 'object' || Array.isArray( body ) ) {
      return json( { error: 'A valid JSON vehicle payload is required.' }, 400 );
    }
    const rawBody = body as Record<string, unknown>;
    const parsed = validateVehiclePayload( rawBody, true );
    if ( parsed.errors.length > 0 ) {
      return json( { error: parsed.errors[ 0 ], details: parsed.errors }, 400 );
    }

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if ( rawBody.vehicle_type !== undefined ) {patch.vehicle_type = parsed.vehicleType;}
    if ( rawBody.plate_number !== undefined && parsed.plateNumber !== existing.plate_number ) {
      const { data: conflict } = await auth.admin
        .from( 'vehicles' )
        .select( 'vehicle_id' )
        .eq( 'plate_number', parsed.plateNumber )
        .neq( 'vehicle_id', route.id )
        .maybeSingle();
      if ( conflict ) {
        return json( { error: 'A vehicle with this plate number is already registered.', code: 'DUPLICATE_PLATE' }, 409 );
      }
      patch.plate_number = parsed.plateNumber;
      if ( !canManageVehicles ) {
        // Plate change invalidates prior approval and requires re-verification.
        patch.registration_status = 'pending';
      }
    }
    if ( rawBody.capacity !== undefined ) {patch.capacity = parsed.capacity;}
    if ( parsed.make !== undefined ) {patch.make = parsed.make;}
    if ( parsed.model !== undefined ) {patch.model = parsed.model;}
    if ( rawBody.year !== undefined ) {patch.year = parsed.year;}
    if ( parsed.color !== undefined ) {patch.color = parsed.color;}

    if ( canManageVehicles && typeof rawBody.registration_status === 'string' ) {
      const nextStatus = rawBody.registration_status.trim().toLowerCase();
      if ( !ALLOWED_REGISTRATION_STATUSES.has( nextStatus ) ) {
        return json( { error: 'Invalid registration_status.' }, 400 );
      }
      patch.registration_status = nextStatus;
    }

    const { data: updated, error: updateErr } = await auth.admin
      .from( 'vehicles' )
      .update( patch )
      .eq( 'vehicle_id', route.id )
      .select( '*' )
      .single();
    if ( updateErr || !updated ) {
      return json( { error: 'Unable to update vehicle.' }, 500 );
    }

    const mapped = mapVehicleRow( updated );
    return json( { ...mapped, vehicle: mapped } );
  }

  // DELETE /vehicles/:id
  if ( request.method === 'DELETE' && route?.id ) {
    const { data: existing, error: fetchErr } = await auth.admin
      .from( 'vehicles' )
      .select( 'vehicle_id, driver_id' )
      .eq( 'vehicle_id', route.id )
      .maybeSingle();
    if ( fetchErr ) {return json( { error: 'Unable to load vehicle.' }, 500 );}
    if ( !existing ) {return json( { error: 'Vehicle not found.' }, 404 );}

    const driver = await getDriverForUser( auth.admin, auth.canonicalUser.id );
    const isOwner = Boolean( driver?.driver_id ) && String( driver.driver_id ) === String( existing.driver_id );
    if ( !isOwner && !canManageVehicles ) {
      return json( { error: 'Not authorized to delete this vehicle.' }, 403 );
    }

    if ( driver?.vehicle_id === route.id ) {
      await auth.admin
        .from( 'drivers' )
        .update( { vehicle_id: null, updated_at: new Date().toISOString() } )
        .eq( 'driver_id', existing.driver_id );
    }

    const { error: deleteErr } = await auth.admin
      .from( 'vehicles' )
      .delete()
      .eq( 'vehicle_id', route.id );
    if ( deleteErr ) {return json( { error: 'Unable to remove vehicle.' }, 500 );}
    return json( { deleted: true, vehicle_id: route.id } );
  }

  return undefined;
}

export async function handleGetDriverProfile( request: Request, path: string ) {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) {return auth.error;}

  const rawId = decodeURIComponent( path.split( '/' )[ 2 ] ?? '' ).trim();
  if ( !rawId ) {
    return json( { error: 'Driver id is required.' }, 400 );
  }

  const admin = getAdminClient();
  // Support lookup by either drivers.driver_id OR users.id / auth_user_id
  let { data: driver } = await admin
    .from( 'drivers' )
    .select( '*' )
    .eq( 'driver_id', rawId )
    .maybeSingle();

  if ( !driver ) {
    const { data: byUser } = await admin
      .from( 'drivers' )
      .select( '*' )
      .eq( 'user_id', rawId )
      .maybeSingle();
    driver = byUser ?? null;
  }

  if ( !driver ) {
    return json( { error: 'Driver not found.' }, 404 );
  }

  const [ { data: userRow }, { data: vehicles }, { count: tripCount }, { data: ratingsData } ] = await Promise.all( [
    admin
      .from( 'users' )
      .select( 'id, full_name, avatar_url, verification_level, created_at, phone_verified_at' )
      .eq( 'id', driver.user_id )
      .maybeSingle(),
    admin
      .from( 'vehicles' )
      .select( '*' )
      .eq( 'driver_id', driver.driver_id )
      .order( 'created_at', { ascending: false } ),
    admin
      .from( 'trips' )
      .select( 'trip_id', { count: 'exact', head: true } )
      .eq( 'driver_id', driver.driver_id )
      .in( 'trip_status', [ 'completed', 'open', 'in_progress' ] ),
    admin
      .from( 'ratings' )
      .select( 'score' )
      .eq( 'driver_id', driver.user_id )
      .limit( 100 ),
  ] );

  const vehicleRows = Array.isArray( vehicles ) ? vehicles : [];
  const primaryVehicle = vehicleRows.find( ( v: Record<string, unknown> ) => v.vehicle_id === driver.vehicle_id ) ?? vehicleRows[ 0 ] ?? null;
  const ratingScores = ( Array.isArray( ratingsData ) ? ratingsData : [] )
    .map( ( r: Record<string, unknown> ) => Number( r.score ) )
    .filter( ( n ) => Number.isFinite( n ) && n > 0 );
  const avgRating = ratingScores.length > 0
    ? Number( ( ratingScores.reduce( ( sum, n ) => sum + n, 0 ) / ratingScores.length ).toFixed( 2 ) )
    : Number( driver.rating ?? 0 );

  const joinedDate = userRow?.created_at ? new Date( String( userRow.created_at ) ) : new Date();
  const yearsActive = Math.max( 1, new Date().getFullYear() - joinedDate.getFullYear() + 1 );

  return json( {
    id: String( driver.driver_id ),
    driver_id: String( driver.driver_id ),
    user_id: String( driver.user_id ),
    name: String( userRow?.full_name ?? 'Wasel Captain' ),
    full_name: String( userRow?.full_name ?? 'Wasel Captain' ),
    avatar_url: userRow?.avatar_url ?? null,
    photo: userRow?.avatar_url ?? null,
    verified: String( driver.driver_status ?? '' ) === 'approved',
    driver_status: String( driver.driver_status ?? 'pending_approval' ),
    verification_level: String( driver.verification_level ?? userRow?.verification_level ?? 'level_0' ),
    rating: avgRating,
    reviewsCount: ratingScores.length,
    tripsCount: tripCount ?? 0,
    totalTrips: tripCount ?? 0,
    yearsActive,
    bio: String( userRow?.verification_level ?? '' ) === 'level_3'
      ? 'سائق موثّق ومعتمد على شبكة واصل للمحافظات.'
      : 'سائق مسجّل على شبكة واصل.',
    languages: [ 'العربية', 'English' ],
    memberSince: userRow?.created_at ?? driver.created_at ?? null,
    joinedYear: joinedDate.getFullYear(),
    vehicle: primaryVehicle ? mapVehicleRow( primaryVehicle ) : null,
    vehicles: vehicleRows.map( mapVehicleRow ),
  } );
}
