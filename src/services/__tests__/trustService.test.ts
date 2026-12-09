import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRpc = vi.hoisted( () => vi.fn() );

vi.mock( '../directSupabase/helpers', () => ( {
  getDb: vi.fn( () => ( { rpc: mockRpc } ) ),
} ) );

describe( 'Direct Trust Driver Mode', () => {
  beforeEach( () => {
    vi.clearAllMocks();
  } );

  it( 'enables driver mode with the caller-bound RPC', async () => {
    mockRpc.mockResolvedValue( { data: { enabled: true, role: 'driver' }, error: null } );

    const { enableDirectTrustDriverMode } = await import( '../directSupabase/trust' );
    const result = await enableDirectTrustDriverMode( 'user-123' );

    expect( result ).toEqual( { enabled: true, role: 'driver' } );
    expect( mockRpc ).toHaveBeenCalledWith( 'app_enable_driver_mode' );
  } );

  it( 'surfaces RPC failures instead of claiming driver mode is enabled', async () => {
    mockRpc.mockResolvedValue( {
      data: null,
      error: new Error( 'Driver mode is unavailable for this account.' ),
    } );

    const { enableDirectTrustDriverMode } = await import( '../directSupabase/trust' );
    await expect( enableDirectTrustDriverMode( 'user-123' ) ).rejects.toThrow(
      'Driver mode is unavailable for this account.',
    );
  } );
} );
