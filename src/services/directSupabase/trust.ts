import { getDb } from './helpers';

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
