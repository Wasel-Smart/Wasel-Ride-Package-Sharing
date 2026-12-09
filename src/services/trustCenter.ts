import type { WaselUser } from '../contexts/LocalAuth';
import { getAuthCallbackUrl, resolveAuthRedirectOrigin } from '../utils/env';
import { supabase } from '../utils/supabase/client';
import { requestEdgeJson, runBackendWorkflow } from './backendWorkflow';
import { enableDirectTrustDriverMode } from './directSupabase';
import { buildFallbackTrustCenterStatus, type ReviewHistoryItem, type TrustCenterStatus } from './trustCenterModel';

function toErrorMessage ( error: unknown ): string {
  if ( error instanceof Error ) { return error.message; }
  return 'Trust Center request failed.';
}

export function isTrustPreviewMode ( user?: WaselUser | null ): user is WaselUser {
  if ( !user ) { return false; }
  // `local` is an E2E-only session marker, intentionally excluded from the
  // production WaselUser type. Keep preview fallback support for that marker
  // without widening the auth model and accidentally treating it as a real mode.
  const backendMode = ( user as unknown as { backendMode?: string } ).backendMode;
  return backendMode === 'demo' || backendMode === 'local';
}

async function getTrustUserId (): Promise<string> {
  if ( !supabase ) {
    throw new Error( 'Supabase client is not initialised' );
  }

  let session;
  try {
    const result = await supabase.auth.getSession();
    session = result.data?.session ?? null;
  } catch {
    throw new Error( 'Unable to verify your session. Please sign in again.' );
  }

  if ( !session?.user?.id ) {
    throw new Error( 'Not authenticated' );
  }
  return session.user.id;
}

export interface StartPhoneVerificationPayload {
  phoneNumber: string;
}

export interface ConfirmPhoneVerificationPayload {
  code: string;
}

export interface DriverDocumentsPayload {
  licenseNumber: string;
  documentReference?: string;
}

export async function getTrustCenterStatus ( user?: WaselUser | null ): Promise<TrustCenterStatus> {
  if ( !supabase ) {
    if ( isTrustPreviewMode( user ) ) { return buildFallbackTrustCenterStatus( user ); }
    throw new Error( 'Live Trust Center is unavailable because Supabase is not initialised.' );
  }

  let session;
  try {
    const result = await supabase.auth.getSession();
    session = result.data?.session ?? null;
  } catch {
    if ( isTrustPreviewMode( user ) ) { return buildFallbackTrustCenterStatus( user ); }
    throw new Error( 'Unable to verify your live session. Please sign in again.' );
  }

  if ( !session ) {
    if ( isTrustPreviewMode( user ) ) { return buildFallbackTrustCenterStatus( user ); }
    throw new Error( 'Not authenticated. Live driver status cannot be verified.' );
  }

  try {
    const payload = await requestEdgeJson<{ status: TrustCenterStatus }>( {
      path: '/v1/trust/status',
      authMode: 'required',
      operation: 'Trust Center status',
    } );
    return payload.status;
  } catch ( error ) {
    // Never substitute cached client state for the live compliance decision.
    // In production, an unavailable status endpoint must remain visibly unknown.
    if ( isTrustPreviewMode( user ) ) {
      return buildFallbackTrustCenterStatus( user );
    }
    throw new Error( toErrorMessage( error ), { cause: error } );
  }
}

export async function fetchReviewHistory ( user?: WaselUser | null ): Promise<ReviewHistoryItem[]> {
  if ( !supabase ) {
    if ( isTrustPreviewMode( user ) ) { return []; }
    throw new Error( 'Live Trust Center review history is unavailable because Supabase is not initialised.' );
  }

  let session;
  try {
    const result = await supabase.auth.getSession();
    session = result.data?.session ?? null;
  } catch {
    if ( isTrustPreviewMode( user ) ) { return []; }
    throw new Error( 'Unable to verify your live session. Please sign in again.' );
  }

  if ( !session ) {
    if ( isTrustPreviewMode( user ) ) { return []; }
    throw new Error( 'Not authenticated. Live review history cannot be verified.' );
  }

  const payload = await requestEdgeJson<{ items: ReviewHistoryItem[] }>( {
    path: '/v1/trust/review-history',
    authMode: 'required',
    operation: 'Trust Center review history',
  } );
  if ( !Array.isArray( payload.items ) ) {
    throw new Error( 'Trust Center review history returned an invalid response.' );
  }
  return payload.items;
}

export async function startTrustPhoneVerification ( payload: StartPhoneVerificationPayload ) {
  const response = await runBackendWorkflow<{
    started: boolean;
    phoneNumber: string;
    expiresAt: string;
    devCode?: string;
    provider?: string;
  }>( {
    operation: 'Phone verification start',
    authMode: 'required',
    // Phone codes must be sent by the trusted edge function. The direct DB
    // fallback cannot deliver an SMS and must never create a fake OTP session.
    fallbackPolicy: 'never',
    operationType: 'write',
    edge: context =>
      requestEdgeJson( {
        path: '/v1/trust/phone/start',
        method: 'POST',
        body: payload,
        authMode: 'required',
        context,
        operation: 'Phone verification start',
      } ),
  } );

  return response;
}

export async function confirmTrustPhoneVerification ( payload: ConfirmPhoneVerificationPayload ) {
  const response = await runBackendWorkflow<{
    verified: boolean;
    phoneNumber: string;
  }>( {
    operation: 'Phone verification confirmation',
    authMode: 'required',
    // Verification must be checked by the provider or trusted edge service.
    fallbackPolicy: 'never',
    operationType: 'write',
    edge: context =>
      requestEdgeJson( {
        path: '/v1/trust/phone/confirm',
        method: 'POST',
        body: payload,
        authMode: 'required',
        context,
        operation: 'Phone verification confirmation',
      } ),
  } );

  return response;
}

export async function enableTrustDriverMode () {
  const response = await runBackendWorkflow<{
    enabled: boolean;
    role: 'driver';
  }>( {
    operation: 'Driver mode enablement',
    authMode: 'required',
    // This operation is a single authenticated, authorization-checked RPC.
    // It is safe to fall back to the caller-bound database function even when
    // general direct table-write fallback is disabled in production.
    fallbackPolicy: 'authenticated-rpc',
    operationType: 'write',
    edge: context =>
      requestEdgeJson( {
        path: '/v1/trust/driver-mode/enable',
        method: 'POST',
        authMode: 'required',
        context,
        operation: 'Driver mode enablement',
      } ),
    fallback: async context => {
      const userId = context.userId ?? ( await getTrustUserId() );
      return enableDirectTrustDriverMode( userId );
    },
  } );

  return response;
}

export async function submitTrustDriverDocuments ( payload: DriverDocumentsPayload ) {
  const response = await runBackendWorkflow<{
    submitted: boolean;
    driverId: string;
  }>( {
    operation: 'Driver documents submission',
    authMode: 'required',
    // Document review changes multiple canonical records and must follow the
    // same server-side workflow as every other production submission.
    fallbackPolicy: 'never',
    operationType: 'write',
    edge: context =>
      requestEdgeJson( {
        path: '/v1/trust/driver-documents/submit',
        method: 'POST',
        body: payload,
        authMode: 'required',
        context,
        operation: 'Driver documents submission',
      } ),
  } );

  return response;
}

export async function resendTrustEmailConfirmation ( email: string ) {
  if ( !supabase ) {
    throw new Error( 'Supabase auth is not configured for email confirmation.' );
  }

  const { error } = await supabase.auth.resend( {
    type: 'signup',
    email,
    options: {
      emailRedirectTo: getAuthCallbackUrl( resolveAuthRedirectOrigin() ),
    },
  } );

  if ( error ) {
    throw error;
  }
}
