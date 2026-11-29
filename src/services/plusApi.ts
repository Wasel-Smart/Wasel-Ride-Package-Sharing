/**
 * WaselPlus API — durable membership and commuter pass operations.
 *
 * Every mutating operation (activate, cancel, start pass, cancel pass) writes
 * to the backend DB *and* updates localStorage so the UI stays in sync while
 * offline / between reloads.
 *
 * Local state is the authoritative read source; the DB is the authority for
 * billing and cross-device state.
 */

import { requestEdgeJson } from './backendWorkflow';
import {
  activateWaselPlus as localActivate,
  cancelCommuterPass as localCancelPass,
  setWaselPlusActive,
  startCommuterPass as localStartPass,
} from './movementMembership';

// ── Types ──────────────────────────────────────────────────────────────────

export interface PlusMembership {
  id: string;
  user_id: string;
  status: 'active' | 'cancelled' | 'expired';
  price_jod: number;
  activated_at: string;
  cancelled_at: string | null;
  expires_at: string | null;
}

export interface CommuterPass {
  id: string;
  user_id: string;
  corridor_id: string;
  corridor_label: string;
  price_jod: number;
  status: 'active' | 'cancelled';
  started_at: string;
  cancelled_at: string | null;
}

export interface PlusMembershipStatus {
  membership: PlusMembership | null;
  pass: CommuterPass | null;
  movementCredits: number;
}

// ── API helpers ────────────────────────────────────────────────────────────

/**
 * Load the current membership, commuter pass and credit balance from the DB.
 * Falls back gracefully — callers should not crash on failure.
 */
export async function fetchPlusMembershipStatus (): Promise<PlusMembershipStatus | null> {
  try {
    return await requestEdgeJson<PlusMembershipStatus>( {
      path: '/plus/membership',
      operation: 'fetchPlusMembershipStatus',
      authMode: 'authenticated',
      method: 'GET',
    } );
  } catch {
    return null;
  }
}

/**
 * Activate WaselPlus in the DB, then sync local state.
 * Throws on failure so the caller can surface an error message.
 */
export async function activatePlusMembership (): Promise<PlusMembership> {
  const result = await requestEdgeJson<{ membership: PlusMembership }>( {
    path: '/plus/membership/activate',
    operation: 'activatePlusMembership',
    authMode: 'authenticated',
    method: 'POST',
  } );
  // Keep localStorage in sync so the UI reflects the new state immediately
  localActivate();
  return result.membership;
}

/**
 * Cancel WaselPlus in the DB, then sync local state.
 */
export async function cancelPlusMembership (): Promise<PlusMembership> {
  const result = await requestEdgeJson<{ membership: PlusMembership }>( {
    path: '/plus/membership/cancel',
    operation: 'cancelPlusMembership',
    authMode: 'authenticated',
    method: 'POST',
  } );
  setWaselPlusActive( false );
  return result.membership;
}

/**
 * Start a commuter pass on a specific corridor.
 * Cancels the existing pass server-side before creating the new one.
 */
export async function startCommuterPass ( params: {
  corridor_id: string;
  corridor_label: string;
  price_jod: number;
} ): Promise<CommuterPass> {
  const result = await requestEdgeJson<{ pass: CommuterPass }>( {
    path: '/plus/pass/start',
    operation: 'startCommuterPass',
    authMode: 'authenticated',
    method: 'POST',
    body: params,
  } );
  localStartPass( params.corridor_id );
  return result.pass;
}

/**
 * Cancel the active commuter pass.
 */
export async function cancelCommuterPass (): Promise<CommuterPass> {
  const result = await requestEdgeJson<{ pass: CommuterPass }>( {
    path: '/plus/pass/cancel',
    operation: 'cancelCommuterPass',
    authMode: 'authenticated',
    method: 'POST',
  } );
  localCancelPass();
  return result.pass;
}
