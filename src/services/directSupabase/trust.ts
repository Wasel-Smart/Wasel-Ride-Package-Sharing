import { getDb } from './helpers';
import { buildUserContext } from './userContext';
import type { DriverRow } from './types';

function isDriverRole ( role?: string | null ): boolean {
  return role === 'driver' || role === 'both';
}

function isDriverModeEnabledResponse (
  value: unknown,
): value is { enabled: true; role: 'driver' } {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray( value ) &&
    'enabled' in value &&
    value.enabled === true &&
    'role' in value &&
    value.role === 'driver'
  );
}

export async function enableDirectTrustDriverMode ( _userId: string ) {
  const db = getDb();

  const { data, error } = await db.rpc( 'app_enable_driver_mode' );
  if ( error ) { throw error; }
  if ( !isDriverModeEnabledResponse( data ) ) {
    throw new Error( 'Driver mode could not be enabled. Please try again.' );
  }

  return {
    enabled: true,
    role: 'driver' as const,
  };
}

export async function submitDirectTrustDriverDocuments (
  userId: string,
  input: { licenseNumber: string; documentReference?: string },
) {
  const context = await buildUserContext( userId );
  if ( !isDriverRole( context.user.role ) ) {
    throw new Error( 'Enable Driver mode before submitting driver documents.' );
  }

  const licenseNumber = input.licenseNumber.trim();
  if ( licenseNumber.length < 4 ) {
    throw new Error( 'Enter the driver license number before submitting.' );
  }

  const db = getDb();
  // All document submissions are queued for operator review at level_2.
  // Auto-approval is intentionally removed: driver clearance requires a human
  // review step regardless of phone verification or document completeness.
  const currentLevel = String( context.user.verification_level ?? 'level_0' );
  const nextLevel = currentLevel === 'level_3' ? 'level_3' : 'level_2';
  const driverPatch = {
    license_number: licenseNumber,
    driver_status: 'pending_approval',
    background_check_status: 'pending',
    verification_level: nextLevel,
  };

  let driver = context.driver as DriverRow | null;
  if ( driver?.driver_id ) {
    const { error } = await db
      .from( 'drivers' )
      .update( driverPatch )
      .eq( 'driver_id', driver.driver_id );
    if ( error ) { throw error; }
  } else {
    const { data, error } = await db
      .from( 'drivers' )
      .insert( {
        user_id: context.user.id,
        ...driverPatch,
      } )
      .select( 'driver_id' )
      .single();
    if ( error ) { throw error; }
    driver = data as DriverRow;
  }

  if ( nextLevel !== currentLevel ) {
    const { error: levelError } = await db
      .from( 'users' )
      .update( { verification_level: nextLevel } )
      .eq( 'id', context.user.id );
    if ( levelError ) { throw levelError; }
  }

  const { error: verificationError } = await db.from( 'verification_records' ).insert( {
    user_id: context.user.id,
    document_status: 'pending',
    verification_level: nextLevel,
    provider_reference: 'driver_documents',
    document_reference: input.documentReference?.trim() || null,
    failure_reason: null,
  } );
  if ( verificationError ) { throw verificationError; }

  return {
    submitted: true,
    driverId: String( driver?.driver_id ?? '' ),
  };
}
