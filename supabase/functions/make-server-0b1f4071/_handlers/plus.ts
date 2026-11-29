/**
 * WaselPlus membership and commuter pass handlers.
 *
 * Routes (all require an authenticated user):
 *   GET  /plus/membership          -- current membership + pass + credit balance
 *   POST /plus/membership/activate -- activate (or re-activate) WaselPlus
 *   POST /plus/membership/cancel   -- cancel WaselPlus
 *   GET  /plus/pass                -- current commuter pass
 *   POST /plus/pass/start          -- start a commuter pass on a corridor
 *   POST /plus/pass/cancel         -- cancel the active commuter pass
 *   POST /plus/credits             -- record a movement credit event (service-role only)
 */

import {
  authenticateRequest,
  consumeRateLimit,
  json,
} from './shared.ts';

// ── types ────────────────────────────────────────────────────────────────────

interface PlusMembershipRow {
  id: string;
  user_id: string;
  status: 'active' | 'cancelled' | 'expired';
  price_jod: number;
  activated_at: string;
  cancelled_at: string | null;
  expires_at: string | null;
}

interface CommuterPassRow {
  id: string;
  user_id: string;
  corridor_id: string;
  corridor_label: string;
  price_jod: number;
  status: 'active' | 'cancelled';
  started_at: string;
  cancelled_at: string | null;
}

// ── helpers ──────────────────────────────────────────────────────────────────

const PLUS_PRICE_JOD = 4.990;

function notFound ( message: string ): Response {
  return json( { error: message }, 404 );
}

function conflict ( message: string ): Response {
  return json( { error: message }, 409 );
}

function forbidden ( message: string ): Response {
  return json( { error: message }, 403 );
}

// ── GET /plus/membership ─────────────────────────────────────────────────────

export async function handleGetPlusMembership ( request: Request ): Promise<Response> {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) { return auth.error; }

  const userId = auth.user.id;
  const sb = auth.admin;

  const [ membershipRes, passRes, creditsRes ] = await Promise.all( [
    sb.from( 'wasel_plus_memberships' )
      .select( '*' )
      .eq( 'user_id', userId )
      .eq( 'status', 'active' )
      .maybeSingle(),
    sb.from( 'commuter_passes' )
      .select( '*' )
      .eq( 'user_id', userId )
      .eq( 'status', 'active' )
      .maybeSingle(),
    sb.from( 'movement_credits' )
      .select( 'delta' )
      .eq( 'user_id', userId ),
  ] );

  if ( membershipRes.error ) { return json( { error: 'Failed to load membership.' }, 500 ); }
  if ( passRes.error )       { return json( { error: 'Failed to load commuter pass.' }, 500 ); }
  if ( creditsRes.error )    { return json( { error: 'Failed to load credits.' }, 500 ); }

  const totalCredits = ( creditsRes.data ?? [] ).reduce(
    ( sum: number, row: { delta: number } ) => sum + ( row.delta ?? 0 ), 0,
  );

  return json( {
    membership: membershipRes.data as PlusMembershipRow | null,
    pass: passRes.data as CommuterPassRow | null,
    movementCredits: totalCredits,
  } );
}

// ── POST /plus/membership/activate ───────────────────────────────────────────

export async function handleActivatePlusMembership ( request: Request ): Promise<Response> {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) { return auth.error; }

  const userId = auth.user.id;
  const sb = auth.admin;

  // Rate-limit: 5 activations per 10 minutes (guards against toggling loop)
  const rl = await consumeRateLimit( `plus:activate:${ userId }`, 5, 600 );
  if ( rl ) { return rl; }

  // Check if already active
  const { data: existing } = await sb
    .from( 'wasel_plus_memberships' )
    .select( 'id, status' )
    .eq( 'user_id', userId )
    .eq( 'status', 'active' )
    .maybeSingle();

  if ( existing ) {
    return conflict( 'WaselPlus is already active.' );
  }

  const { data, error } = await sb
    .from( 'wasel_plus_memberships' )
    .insert( {
      user_id: userId,
      status: 'active',
      price_jod: PLUS_PRICE_JOD,
    } )
    .select()
    .single();

  if ( error ) { return json( { error: 'Failed to activate WaselPlus.' }, 500 ); }

  // Award pass_started credits (45 points)
  await sb.from( 'movement_credits' ).insert( {
    user_id: userId,
    delta: 45,
    reason: 'pass_started',
    reference_id: ( data as PlusMembershipRow ).id,
  } );

  return json( { membership: data as PlusMembershipRow }, 201 );
}

// ── POST /plus/membership/cancel ─────────────────────────────────────────────

export async function handleCancelPlusMembership ( request: Request ): Promise<Response> {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) { return auth.error; }

  const userId = auth.user.id;
  const sb = auth.admin;

  const { data: existing, error: fetchErr } = await sb
    .from( 'wasel_plus_memberships' )
    .select( 'id' )
    .eq( 'user_id', userId )
    .eq( 'status', 'active' )
    .maybeSingle();

  if ( fetchErr ) { return json( { error: 'Failed to load membership.' }, 500 ); }
  if ( !existing ) { return notFound( 'No active WaselPlus membership found.' ); }

  const { data, error } = await sb
    .from( 'wasel_plus_memberships' )
    .update( { status: 'cancelled', cancelled_at: new Date().toISOString() } )
    .eq( 'id', ( existing as { id: string } ).id )
    .select()
    .single();

  if ( error ) { return json( { error: 'Failed to cancel WaselPlus.' }, 500 ); }

  return json( { membership: data as PlusMembershipRow } );
}

// ── GET /plus/pass ────────────────────────────────────────────────────────────

export async function handleGetCommuterPass ( request: Request ): Promise<Response> {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) { return auth.error; }

  const { data, error } = await auth.admin
    .from( 'commuter_passes' )
    .select( '*' )
    .eq( 'user_id', auth.user.id )
    .eq( 'status', 'active' )
    .maybeSingle();

  if ( error ) { return json( { error: 'Failed to load commuter pass.' }, 500 ); }
  return json( { pass: data as CommuterPassRow | null } );
}

// ── POST /plus/pass/start ─────────────────────────────────────────────────────

export async function handleStartCommuterPass ( request: Request ): Promise<Response> {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) { return auth.error; }

  const userId = auth.user.id;
  const sb = auth.admin;

  let body: { corridor_id?: string; corridor_label?: string; price_jod?: number };
  try { body = await request.json(); }
  catch { return json( { error: 'Invalid JSON body.' }, 400 ); }

  const { corridor_id, corridor_label, price_jod } = body;
  if ( !corridor_id || typeof corridor_id !== 'string' ) {
    return json( { error: 'corridor_id is required.' }, 400 );
  }
  if ( !corridor_label || typeof corridor_label !== 'string' ) {
    return json( { error: 'corridor_label is required.' }, 400 );
  }
  const passPrice = typeof price_jod === 'number' && price_jod > 0 ? price_jod : PLUS_PRICE_JOD;

  // Cancel any existing pass first
  await sb
    .from( 'commuter_passes' )
    .update( { status: 'cancelled', cancelled_at: new Date().toISOString() } )
    .eq( 'user_id', userId )
    .eq( 'status', 'active' );

  const { data, error } = await sb
    .from( 'commuter_passes' )
    .insert( {
      user_id: userId,
      corridor_id,
      corridor_label,
      price_jod: passPrice,
      status: 'active',
    } )
    .select()
    .single();

  if ( error ) { return json( { error: 'Failed to start commuter pass.' }, 500 ); }

  // Award movement credits
  await sb.from( 'movement_credits' ).insert( {
    user_id: userId,
    delta: 45,
    reason: 'pass_started',
    reference_id: ( data as CommuterPassRow ).id,
  } );

  return json( { pass: data as CommuterPassRow }, 201 );
}

// ── POST /plus/pass/cancel ────────────────────────────────────────────────────

export async function handleCancelCommuterPass ( request: Request ): Promise<Response> {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) { return auth.error; }

  const userId = auth.user.id;
  const sb = auth.admin;

  const { data: existing, error: fetchErr } = await sb
    .from( 'commuter_passes' )
    .select( 'id' )
    .eq( 'user_id', userId )
    .eq( 'status', 'active' )
    .maybeSingle();

  if ( fetchErr ) { return json( { error: 'Failed to load pass.' }, 500 ); }
  if ( !existing ) { return notFound( 'No active commuter pass found.' ); }

  const { data, error } = await sb
    .from( 'commuter_passes' )
    .update( { status: 'cancelled', cancelled_at: new Date().toISOString() } )
    .eq( 'id', ( existing as { id: string } ).id )
    .select()
    .single();

  if ( error ) { return json( { error: 'Failed to cancel commuter pass.' }, 500 ); }
  return json( { pass: data as CommuterPassRow } );
}

// ── POST /plus/credits ────────────────────────────────────────────────────────

export async function handleRecordMovementCredits ( request: Request ): Promise<Response> {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) { return auth.error; }

  // Only service-role callers (server-side) may insert credits for other users
  if ( auth.role !== 'service_role' ) {
    return forbidden( 'Only the server may record movement credits.' );
  }

  let body: { user_id?: string; delta?: number; reason?: string; reference_id?: string };
  try { body = await request.json(); }
  catch { return json( { error: 'Invalid JSON body.' }, 400 ); }

  const { user_id, delta, reason, reference_id } = body;
  if ( !user_id ) { return json( { error: 'user_id is required.' }, 400 ); }
  if ( typeof delta !== 'number' ) { return json( { error: 'delta (number) is required.' }, 400 ); }
  if ( !reason ) { return json( { error: 'reason is required.' }, 400 ); }

  const { error } = await auth.admin.from( 'movement_credits' ).insert( {
    user_id, delta, reason, reference_id: reference_id ?? null,
  } );

  if ( error ) { return json( { error: 'Failed to record credits.' }, 500 ); }
  return json( { ok: true }, 201 );
}
