import {
    json,
    ensureRuntimeAdminAccess,
    authenticateRequest,
    getAdminClient,
    getFunctionBaseUrl,
    executeSqlStatements,
    COMMUNICATIONS_OPERATIONS_SQL,
    COMMUNICATIONS_RUNTIME_SQL,
    deliveryEnv,
    getTwilioAuthPair,
    hasTwilioVerifyRuntime,
    hasWorkerAccess,
    processQueuedDeliveries,
    consumeRateLimit,
} from './shared.ts';

import {
  type CommunicationDeliveryRecord,
  buildIdempotencyKey,
  buildResendPayload,
  buildSendgridPayload,
  determineProviderName,
} from '../_shared/communication-runtime.ts';


export async function handleGetCommunicationPreferences ( request: Request ) {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) {return auth.error;}

  const { data, error } = await auth.admin
    .from( 'communication_preferences' )
    .select( '*' )
    .eq( 'user_id', auth.canonicalUser.id )
    .maybeSingle();

  if ( error ) {
    return json( { error: 'Internal server error' } ), 500 );
  }

  return json( { preferences: data ?? null } );
}

export async function handlePatchCommunicationPreferences ( request: Request ) {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) {return auth.error;}

  const body = await request.json().catch( () => ( {} ) );
  const patch = {
    user_id: auth.canonicalUser.id,
    in_app_enabled: body.inApp,
    push_enabled: body.push,
    email_enabled: body.email,
    sms_enabled: body.sms,
    whatsapp_enabled: body.whatsapp,
    trip_updates_enabled: body.tripUpdates,
    booking_requests_enabled: body.bookingRequests,
    messages_enabled: body.messages,
    promotions_enabled: body.promotions,
    prayer_reminders_enabled: body.prayerReminders,
    critical_alerts_enabled: body.criticalAlerts,
    preferred_language: body.preferredLanguage === 'ar' ? 'ar' : 'en',
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await auth.admin
    .from( 'communication_preferences' )
    .upsert( patch, { onConflict: 'user_id' } )
    .select( '*' )
    .single();

  if ( error ) {
    return json( { error: 'Internal server error' } ), 500 );
  }

  return json( { preferences: data } );
}

export async function handleQueueCommunicationDeliveries ( request: Request ) {
  const auth = await authenticateRequest( request );
  if ( 'error' in auth ) {return auth.error;}

  const body = await request.json().catch( () => ( {} ) );
  const rawDeliveries: Array<Record<string, unknown>> = Array.isArray( body.deliveries ) ? body.deliveries : [];

  // This route queues messages that are sent from the platform's own Resend/
  // SendGrid/Twilio accounts. It used to accept any destination, subject and body
  // from any signed-in user, which made it an open SMS/email relay (SMS pumping,
  // phishing from the platform's sender domain). Messages may now only go to the
  // caller's own email, or to their own phone once it has been OTP-verified; any
  // client-supplied destination is ignored.
  const limited = await consumeRateLimit( auth.admin, `communications-deliver:${ auth.canonicalUser.id }`, 60, { windowSeconds: 3600 } );
  if ( limited ) {return limited;}

  const ownEmail = String( auth.canonicalUser.email ?? auth.authUser.email ?? '' ).trim();
  const ownPhone = auth.canonicalUser.phone_verified_at ? String( auth.canonicalUser.phone_number ?? '' ).trim() : '';
  const MAX_DELIVERIES_PER_REQUEST = 10;

  const deliveries = rawDeliveries.slice( 0, MAX_DELIVERIES_PER_REQUEST ).flatMap( ( delivery ) => {
    const channel = String( delivery?.channel ?? 'email' );
    const destination = channel === 'email'
      ? ownEmail
      : ( channel === 'sms' || channel === 'whatsapp' ) ? ownPhone : '';
    if ( !destination ) {return [];}
    return [ {
      ...delivery,
      channel,
      destination,
      subject: typeof delivery?.subject === 'string' ? delivery.subject.slice( 0, 200 ) : undefined,
      body: String( delivery?.body ?? '' ).slice( 0, 2000 ),
      // Namespaced per user so one account cannot pre-claim (and thereby suppress)
      // another account's idempotency key.
      idempotencyKey: typeof delivery?.idempotencyKey === 'string' && delivery.idempotencyKey
        ? `${ auth.canonicalUser.id }:${ delivery.idempotencyKey }`.slice( 0, 200 )
        : undefined,
    } ];
  } );
  const now = new Date().toISOString();

  if ( deliveries.length === 0 ) {
    return json( { queued: 0 } );
  }

  const rows = deliveries.map( ( delivery: Record<string, unknown>, index: number ) => {
// Stripping control characters is the point of this sanitiser. \p{Cc} covers
    // U+0000-U+001F and U+007F-U+009F; tab, newline and carriage return survive.
    const payloadBody = String( delivery.body ?? '' ).replace( /[^\P{Cc}\t\n\r]/gu, '' );
    return {
      user_id: auth.canonicalUser.id,
      notification_id: typeof body.notificationId === 'string' ? body.notificationId : null,
      channel: String( delivery.channel ?? 'email' ),
      delivery_status: 'queued',
      destination: typeof delivery.destination === 'string' ? delivery.destination : null,
      subject: typeof delivery.subject === 'string' ? delivery.subject : null,
      payload: {
        body: payloadBody,
        metadata: delivery.metadata ?? null,
      },
      provider_name: determineProviderName( String( delivery.channel ?? 'email' ) ),
      queued_at: now,
      updated_at: now,
      idempotency_key:
        typeof delivery.idempotencyKey === 'string' && delivery.idempotencyKey
          ? delivery.idempotencyKey
          : buildIdempotencyKey( {
            deliveryId: `${ body.notificationId ?? 'direct' }-${ index }`,
            channel: String( delivery.channel ?? 'email' ),
            destination: typeof delivery.destination === 'string' ? delivery.destination : null,
            body: payloadBody,
          } ),
    };
  } );

  const { data, error } = await auth.admin
    .from( 'communication_deliveries' )
    .upsert( rows, { onConflict: 'idempotency_key', ignoreDuplicates: true } )
    .select( '*' );

  if ( error ) {
    return json( { error: 'Internal server error' } ), 500 );
  }

  if ( Deno.env.get( 'COMMUNICATION_PROCESS_INLINE' ) === 'true' && hasWorkerAccess( request ) ) {
    await processQueuedDeliveries( auth.admin, getFunctionBaseUrl( request ) );
  }

  return json( { queued: Array.isArray( data ) ? data.length : rows.length, deliveries: data ?? [] }, 202 );
}

export async function handleProcessCommunicationQueue ( request: Request ) {
  if ( !hasWorkerAccess( request ) ) {
    return json( { error: 'Missing worker secret' }, 401 );
  }

  const admin = getAdminClient();
  const result = await processQueuedDeliveries( admin, getFunctionBaseUrl( request ) );
  return json( result );
}

export async function handleSendTestCommunication ( request: Request ) {
  const accessError = ensureRuntimeAdminAccess( request );
  if ( accessError ) {return accessError;}

  const body = await request.json().catch( () => ( {} ) );
  const channel = String( body.channel ?? 'email' );

  if ( channel !== 'email' ) {
    return json( { error: 'Only email test sends are enabled in the current live configuration.' }, 400 );
  }

  const destination =
    typeof body.destination === 'string' && body.destination.trim()
      ? body.destination.trim()
      : deliveryEnv.sendgridFromEmail || deliveryEnv.resendFromEmail || null;

  if ( !destination ) {
    return json( { error: 'No destination was provided and no email sender address is configured.' }, 400 );
  }

  const delivery: CommunicationDeliveryRecord = {
    delivery_id: crypto.randomUUID(),
    channel: 'email',
    destination,
    subject: typeof body.subject === 'string' && body.subject.trim()
      ? body.subject.trim()
      : 'Wasel live communications test',
    payload: {
      body:
        typeof body.message === 'string' && body.message.trim()
          ? body.message.trim()
          : `Live communications test from Wasel at ${ new Date().toISOString() }`,
    },
    provider_name: deliveryEnv.resendApiKey && deliveryEnv.resendFromEmail ? 'resend' : 'sendgrid',
    external_reference: null,
    attempts_count: 0,
  };

  try {
    const providerRequest = deliveryEnv.resendApiKey && deliveryEnv.resendFromEmail
      ? buildResendPayload( delivery, deliveryEnv )
      : buildSendgridPayload( delivery, deliveryEnv );

    const response = await fetch( providerRequest.url, providerRequest.init );
    const responseBody = await response.json().catch( () => ( {} ) );

    if ( !response.ok ) {
      return json( {
        success: false,
        channel,
        destination,
        provider: delivery.provider_name,
        error:
          typeof responseBody?.message === 'string'
            ? responseBody.message
            : typeof responseBody?.error === 'string'
              ? responseBody.error
              : `Provider returned HTTP ${ response.status }`,
        response: responseBody,
      }, 502 );
    }

    return json( {
      success: true,
      channel,
      destination,
      provider: delivery.provider_name,
      response: responseBody,
    } );
  } catch ( error ) {
    return json( {
      success: false,
      channel,
      destination,
      provider: delivery.provider_name,
      error: error instanceof Error ? error.message : String( error ),
    }, 500 );
  }
}

export async function handleProviderDiagnostics ( request: Request ) {
  const accessError = ensureRuntimeAdminAccess( request );
  if ( accessError ) {return accessError;}

  const diagnostics: Record<string, unknown> = {
    resend: {
      configured: Boolean( deliveryEnv.resendApiKey && deliveryEnv.resendFromEmail ),
    },
    sendgrid: {
      configured: Boolean( deliveryEnv.sendgridApiKey && deliveryEnv.sendgridFromEmail ),
    },
    twilio: {
      configured: Boolean( deliveryEnv.twilioAccountSid && getTwilioAuthPair() ),
      messagingServiceConfigured: Boolean( deliveryEnv.twilioMessagingServiceSid ),
      smsFromConfigured: Boolean( deliveryEnv.twilioSmsFrom ),
      whatsappFromConfigured: Boolean( deliveryEnv.twilioWhatsappFrom ),
      verifyConfigured: hasTwilioVerifyRuntime(),
    },
  };

  if ( deliveryEnv.sendgridApiKey ) {
    try {
      const response = await fetch( 'https://api.sendgrid.com/v3/user/account', {
        headers: {
          Authorization: `Bearer ${ deliveryEnv.sendgridApiKey }`,
        },
      } );
      diagnostics.sendgrid = {
        ...( diagnostics.sendgrid as Record<string, unknown> ),
        authOk: response.ok,
        status: response.status,
        response: await response.json().catch( () => null ),
      };
    } catch ( error ) {
      diagnostics.sendgrid = {
        ...( diagnostics.sendgrid as Record<string, unknown> ),
        authOk: false,
        error: error instanceof Error ? error.message : String( error ),
      };
    }
  }

  if ( deliveryEnv.twilioAccountSid && deliveryEnv.twilioAuthToken ) {
    const authHeader = `Basic ${ btoa( `${ deliveryEnv.twilioAccountSid }:${ deliveryEnv.twilioAuthToken }` ) }`;
    try {
      const accountResponse = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${ deliveryEnv.twilioAccountSid }.json`,
        { headers: { Authorization: authHeader } },
      );

      const numbersResponse = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${ deliveryEnv.twilioAccountSid }/IncomingPhoneNumbers.json?PageSize=20`,
        { headers: { Authorization: authHeader } },
      );

      const messagingServicesResponse = await fetch(
        `https://messaging.twilio.com/v1/Services?PageSize=20`,
        { headers: { Authorization: authHeader } },
      );

      diagnostics.twilio = {
        ...( diagnostics.twilio as Record<string, unknown> ),
        authOk: accountResponse.ok,
        accountStatus: accountResponse.status,
        incomingNumbersStatus: numbersResponse.status,
        messagingServicesStatus: messagingServicesResponse.status,
        incomingNumbers: numbersResponse.ok
          ? ( ( await numbersResponse.json().catch( () => ( {} ) ) )?.incoming_phone_numbers ?? [] )
            .map( ( item: Record<string, unknown> ) => ( {
              phone_number: item.phone_number,
              sms_url: item.sms_url,
              capabilities: item.capabilities,
            } ) )
          : [],
        messagingServices: messagingServicesResponse.ok
          ? ( ( await messagingServicesResponse.json().catch( () => ( {} ) ) )?.services ?? [] )
            .map( ( item: Record<string, unknown> ) => ( {
              sid: item.sid,
              friendly_name: item.friendly_name,
            } ) )
          : [],
      };
    } catch ( error ) {
      diagnostics.twilio = {
        ...( diagnostics.twilio as Record<string, unknown> ),
        authOk: false,
        error: error instanceof Error ? error.message : String( error ),
      };
    }
  }

  return json( diagnostics );
}

export async function handleApplyCommunicationMigrations ( request: Request ) {
  const accessError = ensureRuntimeAdminAccess( request );
  if ( accessError ) {return accessError;}

  // See handleApplyModerationMigrations: DDL from a live function is opt-in only.
  if ( Deno.env.get( 'ALLOW_RUNTIME_MIGRATIONS' ) !== 'true' ) {
    return json( { error: 'Runtime migrations are disabled. Apply migrations with `supabase db push`.' }, 410 );
  }

  await executeSqlStatements( COMMUNICATIONS_RUNTIME_SQL );
  await executeSqlStatements( COMMUNICATIONS_OPERATIONS_SQL );

  return json( {
    applied: [
      '20260401223000_communications_runtime_contract.sql',
      '20260401233000_communication_delivery_operations.sql',
    ],
  } );
}
