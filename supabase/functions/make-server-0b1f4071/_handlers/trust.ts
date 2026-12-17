import {
  type AdminClient,
  json,
  authenticateRequest,
  buildTrustStatus,
  PHONE_NUMBER_IN_USE_MESSAGE,
  PHONE_VERIFICATION_TTL_MINUTES,
  TWILIO_VERIFY_SERVICE_SID,
  checkTwilioPhoneVerification,
  constantTimeEqual,
  consumeRateLimit,
  generateOtpCode,
  hasTwilioVerifyRuntime,
  hashOtpCode,
  isExpired,
  isPhoneNumberUniqueViolation,
  sendTwilioOtpSms,
  startTwilioPhoneVerification,
  hashSecretForRateLimit,
} from './shared.ts';

import {
  isValidE164Phone,
  normalizePhoneNumber,
} from '../_shared/phone.ts';

const PHONE_ACTION_UNAVAILABLE_MESSAGE =
  'Phone verification is temporarily unavailable. Please try again.';

/**
 * A provider outage, a DNS failure or any other escaped exception must not reach
 * the top-level handler in index.ts: that catch rewrites everything into a 500
 * "Internal server error" with no diagnostic detail, which is what surfaced to
 * the user. Logging the real cause and answering with a typed 502 keeps phone
 * verification failures actionable and keeps the retry semantics correct.
 */
function logPhoneActionFailure ( route: string, error: unknown ): void {
  console.error( '[Edge] phone verification action failed', {
    route,
    message: error instanceof Error ? error.message : String( error ),
  } );
}

function phoneActionUnavailable ( route: string, error: unknown ): Response {
  logPhoneActionFailure( route, error );

  return json( { error: PHONE_ACTION_UNAVAILABLE_MESSAGE }, 502 );
}

/** Log the database detail server-side; never echo raw DB/PostgREST text to the client. */
function phoneServerError ( route: string, error: { message?: string } | null | undefined ): Response {
  logPhoneActionFailure( route, error?.message ?? error );

  return json( { error: 'Something went wrong. Please try again.', code: 'internal_error' }, 500 );
}

/**
 * The number is written to the profile before the code is delivered so the UI can
 * show it. If delivery then fails the pending number must be rolled back,
 * otherwise a failed attempt silently destroys a number the user had already
 * verified.
 */
export async function restorePhoneAfterFailedDelivery (
  admin: AdminClient,
  userId: string,
  previousPhoneNumber: string | null,
  previousPhoneVerifiedAt: string | null,
): Promise<void> {
  const { error } = await admin
    .from( 'users' )
    .update({ phone_number: previousPhoneNumber, phone_verified_at: previousPhoneVerifiedAt })
    .eq( 'id', userId );
  if ( error ) {
    console.error( '[Edge] phone rollback after failed delivery', error.message );
  }
}


export async function handleGetTrustStatus ( request: Request ) {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) {return auth.error;}

  try {
    const status = await buildTrustStatus( auth );
    return json( { status } );
  } catch ( error ) {
    logPhoneActionFailure( 'trust/status', error );

    return json( { error: 'Trust Center status is temporarily unavailable.' }, 502 );
  }
}

export async function handleStartPhoneVerification ( request: Request ) {
  try {
    return await startPhoneVerification( request );
  } catch ( error ) {
    return phoneActionUnavailable( 'trust/phone/start', error );
  }
}

async function startPhoneVerification ( request: Request ) {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) {return auth.error;}

  const body = await request.json().catch( () => ( {} ) );
  const phoneNumber = normalizePhoneNumber( body.phoneNumber );
  const requestedChannel = body.channel === 'whatsapp' ? 'whatsapp' : 'sms';
  if ( !isValidE164Phone( phoneNumber ) ) {
    return json( { error: 'Enter a valid E.164 phone number such as +962791234567.' }, 400 );
  }

  const rateLimited = await consumeRateLimit(
    auth.admin,
    `phone-verify-send:${ auth.canonicalUser.id }`,
    3,
    { windowSeconds: 15 * 60, failClosed: true },
  );
  if ( rateLimited ) {return rateLimited;}

  // Account-only throttling can be bypassed by creating multiple accounts.
  // Enforce an additional distributed cap per destination, storing only a
  // keyed hash in the rate-limit table so phone numbers never become bucket IDs.
  const destinationKey = await hashSecretForRateLimit( phoneNumber, 'phone-verification-destination' );
  const destinationLimited = await consumeRateLimit(
    auth.admin,
    `phone-verify-destination:${ destinationKey }`,
    5,
    { windowSeconds: 60 * 60, failClosed: true },
  );
  if ( destinationLimited ) {return destinationLimited;}

  const { data: existingPhoneOwner, error: phoneOwnerError } = await auth.admin
    .from( 'users' )
    .select( 'id' )
    .eq( 'phone_number', phoneNumber )
    .neq( 'id', auth.canonicalUser.id )
    .maybeSingle();
  if ( phoneOwnerError ) {
    return phoneServerError( 'trust/phone/start:owner-lookup', phoneOwnerError );
  }
  if ( existingPhoneOwner ) {
    return json( { error: PHONE_NUMBER_IN_USE_MESSAGE }, 409 );
  }

  const now = new Date().toISOString();
  const expiresAt = new Date(
    Date.now() + PHONE_VERIFICATION_TTL_MINUTES * 60 * 1000,
  ).toISOString();
  const devMode = Deno.env.get( 'PHONE_OTP_DEV_MODE' ) === 'true';
  const useTwilioVerify = hasTwilioVerifyRuntime() && !devMode;

  // Production phone verification must use Twilio Verify. Do not silently
  // downgrade to a locally generated OTP delivered through Programmable SMS:
  // a missing Verify service or incomplete credentials must fail before any
  // profile or OTP-session mutation. Local development can explicitly opt in
  // to PHONE_OTP_DEV_MODE=true and use the development-only OTP path.
  if ( !devMode && !useTwilioVerify ) {
    return json(
      {
        error: 'Phone verification is not configured. Please contact support.',
        code: 'phone_verification_unavailable',
      },
      503,
    );
  }

  const code = useTwilioVerify ? null : generateOtpCode();
  const otpHash = useTwilioVerify ? `twilio-verify:${ TWILIO_VERIFY_SERVICE_SID }` : await hashOtpCode( code ?? '' );

  const { error: invalidateError } = await auth.admin
    .from( 'otp_sessions' )
    .update( { consumed_at: now } )
    .eq( 'user_id', auth.canonicalUser.id )
    .eq( 'purpose', 'driver_action' )
    .is( 'consumed_at', null );
  if ( invalidateError ) {
    return phoneServerError( 'trust/phone/start:invalidate-otp', invalidateError );
  }

  const previousPhoneNumber = auth.canonicalUser.phone_number;
  const previousPhoneVerifiedAt = auth.canonicalUser.phone_verified_at;

  const { error: userError } = await auth.admin
    .from( 'users' )
    .update( {
      phone_number: phoneNumber,
      phone_verified_at: null,
    } )
    .eq( 'id', auth.canonicalUser.id );
  if ( userError ) {
    if ( isPhoneNumberUniqueViolation( userError ) ) {
      return json( { error: PHONE_NUMBER_IN_USE_MESSAGE }, 409 );
    }

    return phoneServerError( 'trust/phone/start:update-user', userError );
  }

  const { data: otpSession, error: otpError } = await auth.admin
    .from( 'otp_sessions' )
    .insert( {
      user_id: auth.canonicalUser.id,
      phone_number: phoneNumber,
      purpose: 'driver_action',
      otp_hash: otpHash,
      attempts: 0,
      max_attempts: 5,
      expires_at: expiresAt,
    } )
    .select( 'otp_session_id' )
    .single();
  if ( otpError ) {
    await restorePhoneAfterFailedDelivery(
      auth.admin,
      auth.canonicalUser.id,
      previousPhoneNumber,
      previousPhoneVerifiedAt,
    );
    return phoneServerError( 'trust/phone/start:insert-otp', otpError );
  }

  if ( useTwilioVerify ) {
    const verifyResult = await startTwilioPhoneVerification( phoneNumber, requestedChannel );
    if ( !verifyResult.ok ) {
      await auth.admin.from( 'otp_sessions' ).delete().eq( 'otp_session_id', otpSession.otp_session_id );
      await restorePhoneAfterFailedDelivery(
        auth.admin,
        auth.canonicalUser.id,
        previousPhoneNumber,
        previousPhoneVerifiedAt,
      );

      // Log only provider status/code. Do not log credentials, phone numbers,
      // verification codes, or raw provider payloads.
      console.error('[phone-verify] Twilio Verify start failed', {
        status: verifyResult.status ?? null,
        providerCode: verifyResult.providerCode ?? null,
        retryable: verifyResult.retryable,
      });

      return json(
        {
          error: 'Phone verification could not be delivered. Please try again.',
          code: 'phone_verification_provider_error',
        },
        502,
      );
    }

    return json(
      {
        started: true,
        phoneNumber,
        expiresAt,
        channel: requestedChannel,
        provider: 'twilio_verify',
      },
      202,
    );
  }

  if ( devMode ) {
    // Log the code server-side only. Never return it in the response body:
    // any value returned here is readable by the client and would let an
    // unauthenticated observer (MITM, logged response, browser DevTools) skip
    // the SMS step entirely.
    console.log( `[DEV] phone OTP for ${ phoneNumber }: ${ code }` );
    return json(
      {
        started: true,
        phoneNumber,
        expiresAt,
        provider: 'dev_otp',
        // devCode intentionally omitted from the wire response.
        // Read from Supabase edge function logs during local development.
      },
      202,
    );
  }

  const smsResult = await sendTwilioOtpSms( phoneNumber, code ?? '' );
  if ( !smsResult.ok ) {
    await auth.admin.from( 'otp_sessions' ).delete().eq( 'otp_session_id', otpSession.otp_session_id );
    // Same rollback as the Twilio Verify path: a failed send must not leave the user's
    // previously verified number overwritten by the unverified one.
    await restorePhoneAfterFailedDelivery(
      auth.admin,
      auth.canonicalUser.id,
      previousPhoneNumber,
      previousPhoneVerifiedAt,
    );
    return json(
      {
        error:
          smsResult.error ??
          'Phone verification could not be delivered. Check SMS provider configuration.',
      },
      502,
    );
  }

  return json(
    {
      started: true,
      phoneNumber,
      expiresAt,
      provider: 'twilio_sms',
    },
    202,
  );
}

// eslint-disable-next-line complexity
export async function handleConfirmPhoneVerification ( request: Request ) {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) {return auth.error;}

  const body = await request.json().catch( () => ( {} ) );
  const code = String( body.code ?? '' ).trim();
  if ( !/^\d{6}$/.test( code ) ) {
    return json( { error: 'Enter the 6-digit verification code.' }, 400 );
  }

  const rateLimited = await consumeRateLimit(
    auth.admin,
    `phone-verify-check:${ auth.canonicalUser.id }`,
    5,
    { windowSeconds: 15 * 60, failClosed: true },
  );
  if ( rateLimited ) {return rateLimited;}

  const { data: otpSession, error: otpError } = await auth.admin
    .from( 'otp_sessions' )
    .select(
      'otp_session_id, phone_number, otp_hash, attempts, max_attempts, expires_at, consumed_at',
    )
    .eq( 'user_id', auth.canonicalUser.id )
    .eq( 'purpose', 'driver_action' )
    .order( 'created_at', { ascending: false } )
    .limit( 1 )
    .maybeSingle();
  if ( otpError ) {
    return phoneServerError( 'trust/phone/confirm:load-otp', otpError );
  }
  if ( !otpSession || otpSession.consumed_at ) {
    return json( { error: 'Start phone verification before entering a code.' }, 400 );
  }
  if ( isExpired( otpSession.expires_at ) ) {
    return json( { error: 'That verification code expired. Send a new one.' }, 400 );
  }

  const attempts = Number( otpSession.attempts ?? 0 );
  const maxAttempts = Number( otpSession.max_attempts ?? 5 );
  if ( attempts >= maxAttempts ) {
    return json( { error: 'Too many incorrect attempts. Send a new code.' }, 429 );
  }

  const nextAttempts = attempts + 1;
  const usesTwilioVerify = String( otpSession.otp_hash ?? '' ).startsWith( 'twilio-verify:' );
  let isCodeValid: boolean;
  let verificationError = 'That verification code is incorrect.';
  let verificationErrorStatus = 400;

  if ( usesTwilioVerify ) {
    const verifyResult = await checkTwilioPhoneVerification( otpSession.phone_number, code );
    isCodeValid = verifyResult.ok;
    if ( !verifyResult.ok ) {
      verificationError = verifyResult.error;
      verificationErrorStatus = verifyResult.retryable ? 400 : 502;
    }
  } else {
    const hashedCode = await hashOtpCode( code );
    isCodeValid = constantTimeEqual( hashedCode, String( otpSession.otp_hash ?? '' ) );
  }

  if ( !isCodeValid ) {
    const { error: attemptError } = await auth.admin
      .from( 'otp_sessions' )
      .update( { attempts: nextAttempts } )
      .eq( 'otp_session_id', otpSession.otp_session_id );
    if ( attemptError ) {
      return phoneServerError( 'trust/phone/confirm:record-attempt', attemptError );
    }

    return json(
      {
        error:
          nextAttempts >= maxAttempts
            ? 'Too many incorrect attempts. Send a new code.'
            : verificationError,
      },
      verificationErrorStatus,
    );
  }

  const now = new Date().toISOString();
  const { error: consumeError } = await auth.admin
    .from( 'otp_sessions' )
    .update( {
      attempts: nextAttempts,
      consumed_at: now,
    } )
    .eq( 'otp_session_id', otpSession.otp_session_id );
  if ( consumeError ) {
    return phoneServerError( 'trust/phone/confirm:consume-otp', consumeError );
  }

  const nextVerificationLevel =
    String( auth.canonicalUser.verification_level ?? 'level_0' ) === 'level_0'
      ? 'level_1'
      : auth.canonicalUser.verification_level;
  const { error: userError } = await auth.admin
    .from( 'users' )
    .update( {
      phone_number: otpSession.phone_number,
      phone_verified_at: now,
      verification_level: nextVerificationLevel,
    } )
    .eq( 'id', auth.canonicalUser.id );
  if ( userError ) {
    if ( isPhoneNumberUniqueViolation( userError ) ) {
      return json( { error: PHONE_NUMBER_IN_USE_MESSAGE }, 409 );
    }

    return phoneServerError( 'trust/phone/confirm:update-user', userError );
  }

  return json( {
    verified: true,
    phoneNumber: otpSession.phone_number,
  } );
}
