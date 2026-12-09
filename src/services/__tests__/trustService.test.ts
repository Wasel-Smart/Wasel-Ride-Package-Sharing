import { describe, it, expect, vi, beforeEach } from 'vitest';

function createMockQueryBuilder () {
  const builder: any = {
    from: vi.fn(),
    select: vi.fn(),
    eq: vi.fn(),
    neq: vi.fn(),
    single: vi.fn(),
    maybeSingle: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn(),
    order: vi.fn(),
    limit: vi.fn(),
    in: vi.fn(),
    delete: vi.fn(),
    is: vi.fn(),
  };

  Object.keys( builder ).forEach( ( key ) => {
    if ( typeof builder[ key ] === 'function' ) {
      builder[ key ].mockReturnValue( builder );
    }
  } );

  builder.single.mockResolvedValue( { data: null, error: null } );
  builder.maybeSingle.mockResolvedValue( { data: null, error: null } );

  builder.then = ( resolve: ( value: { error: null; data: null } ) => void ) => resolve( { error: null, data: null } );

  return builder;
}

vi.mock( '../directSupabase/helpers', () => {
  const mockDb = {
    from: vi.fn( ( _table: string ) => createMockQueryBuilder() ),
    rpc: vi.fn(),
  };

  return {
    getDb: vi.fn( () => mockDb ),
  };
} );

vi.mock( '../directSupabase/userContext', () => ( {
  buildUserContext: vi.fn(),
} ) );

import { getDb } from '../directSupabase/helpers';
import { buildUserContext } from '../directSupabase/userContext';

// getDb is mocked above to return a plain object of vi.fn()s, but its
// production type (PostgrestQueryBuilder overloads, etc.) doesn't expose
// vitest mock methods like `.mockImplementation`. Cast to `any` here so the
// mock's actual (test-only) shape is usable below without re-casting at
// every call site.
const mockDb = ( getDb as unknown as () => any )() as any;
const mockBuildUserContext = buildUserContext as any;

describe( 'Direct Trust Driver Mode', () => {
  beforeEach( () => {
    vi.clearAllMocks();
  } );

  it( 'enables driver mode', async () => {
    mockDb.rpc.mockResolvedValue( { data: { enabled: true, role: 'driver' }, error: null } );

    const { enableDirectTrustDriverMode } = await import( '../directSupabase/trust' );
    const result = await enableDirectTrustDriverMode( 'user-123' );
    expect( result.enabled ).toBe( true );
    expect( result.role ).toBe( 'driver' );
    expect( mockDb.rpc ).toHaveBeenCalledWith( 'app_enable_driver_mode' );
  } );

  it( 'surfaces an RPC failure instead of claiming driver mode is enabled', async () => {
    mockDb.rpc.mockResolvedValue( {
      data: null,
      error: new Error( 'Driver mode is unavailable for this account.' ),
    } );

    const { enableDirectTrustDriverMode } = await import( '../directSupabase/trust' );
    await expect( enableDirectTrustDriverMode( 'user-123' ) ).rejects.toThrow(
      'Driver mode is unavailable for this account.',
    );
  } );
} );

describe( 'Direct Trust Driver Documents', () => {
  beforeEach( () => {
    vi.clearAllMocks();
  } );

  it( 'submits driver documents for driver role', async () => {
    const { submitDirectTrustDriverDocuments } = await import( '../directSupabase/trust' );
    mockBuildUserContext.mockResolvedValue( {
      user: { id: 'user-123', role: 'driver', verification_level: 'level_2' },
      driver: { driver_id: 'driver-123' },
    } );

    mockDb.from.mockImplementation( ( table: string ) => {
      const builder = createMockQueryBuilder();
      if ( table === 'users' ) {
        builder.update.mockReturnValue( builder );
      } else if ( table === 'drivers' ) {
        builder.single.mockResolvedValue( { data: { driver_id: 'driver-123' }, error: null } );
        builder.update.mockReturnValue( builder );
        builder.insert.mockResolvedValue( { data: { driver_id: 'driver-456' }, error: null } );
      } else if ( table === 'verification_records' ) {
        builder.insert.mockResolvedValue( { error: null } );
      }
      return builder;
    } );

    const result = await submitDirectTrustDriverDocuments( 'user-123', {
      licenseNumber: 'DL123456',
      documentReference: 'doc-ref-1',
    } );

    expect( result.submitted ).toBe( true );
    expect( result.driverId ).toBe( 'driver-123' );
  } );

  it( 'rejects driver documents for non-driver role', async () => {
    const { submitDirectTrustDriverDocuments } = await import( '../directSupabase/trust' );
    mockBuildUserContext.mockResolvedValue( {
      user: { id: 'user-123', role: 'rider' },
    } );

    await expect(
      submitDirectTrustDriverDocuments( 'user-123', { licenseNumber: 'DL123456' } ),
    ).rejects.toThrow( 'Enable Driver mode before submitting driver documents' );
  } );

  it( 'rejects short license numbers', async () => {
    const { submitDirectTrustDriverDocuments } = await import( '../directSupabase/trust' );
    mockBuildUserContext.mockResolvedValue( {
      user: { id: 'user-123', role: 'driver' },
    } );

    mockDb.from.mockImplementation( ( table: string ) => {
      const builder = createMockQueryBuilder();
      if ( table === 'users' ) {
        builder.update.mockReturnValue( builder );
      }
      return builder;
    } );

    await expect(
      submitDirectTrustDriverDocuments( 'user-123', { licenseNumber: 'DL' } ),
    ).rejects.toThrow( 'Enter the driver license number before submitting' );
  } );
} );
