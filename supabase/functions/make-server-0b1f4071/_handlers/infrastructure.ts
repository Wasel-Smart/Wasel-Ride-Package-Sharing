import {
    json,
    CLIQ_CHECKOUT_URL_TEMPLATE,
    RUNTIME_ADMIN_ENABLED,
    SERVICE_NAME,
    STRIPE_SECRET_KEY,
    STRIPE_WASEL_PLUS_PRICE_ID,
    STRIPE_WEBHOOK_SECRET,
    deliveryEnv,
    getWorkerSecret,
    hasTwilioVerifyRuntime,
    hasWorkerAccess,
} from './shared.ts';

import {
  buildPublicHealthPayload,
} from '../_shared/request-security.ts';


async function getOutboxDepth(): Promise<{ outboxPending: number | null; deadLetterCount: number | null }> {
  try {
    const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
    const url = Deno.env.get('SUPABASE_URL');
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !key) return { outboxPending: null, deadLetterCount: null };
    const sb = createClient(url, key);
    const [{ count: pending }, { count: dlq }] = await Promise.all([
      sb.from('outbox_events').select('*', { count: 'exact', head: true }).eq('processed', false),
      sb.from('outbox_events').select('*', { count: 'exact', head: true }).eq('dead_lettered', true),
    ]);
    return { outboxPending: pending ?? null, deadLetterCount: dlq ?? null };
  } catch {
    return { outboxPending: null, deadLetterCount: null };
  }
}

export async function handleHealth ( request: Request ) {
  const broker = await getOutboxDepth();
  const publicPayload = buildPublicHealthPayload( SERVICE_NAME, { broker } );

  const emailConfigured = Boolean( deliveryEnv.resendApiKey && deliveryEnv.resendFromEmail ) ||
    Boolean( deliveryEnv.sendgridApiKey && deliveryEnv.sendgridFromEmail );
  const twilioRestAuthConfigured = Boolean(
    deliveryEnv.twilioAccountSid &&
    ( deliveryEnv.twilioAuthToken || ( deliveryEnv.twilioApiKeySid && deliveryEnv.twilioApiKeySecret ) ),
  );
  const twilioVerifyConfigured = Boolean(
    twilioRestAuthConfigured && Deno.env.get( 'TWILIO_VERIFY_SERVICE_SID' ),
  );
  const twilioSmsFallbackConfigured = Boolean(
    twilioRestAuthConfigured && ( deliveryEnv.twilioMessagingServiceSid || deliveryEnv.twilioSmsFrom ),
  );
  const twilioWebhookConfigured = Boolean(
    deliveryEnv.twilioAuthToken && Deno.env.get( 'TWILIO_WEBHOOK_PUBLIC_URL' ),
  );
  const twilioConfigured = twilioVerifyConfigured || twilioSmsFallbackConfigured ||
    Boolean( twilioRestAuthConfigured && deliveryEnv.twilioWhatsappFrom );
  const sentryConfigured = Boolean( Deno.env.get( 'SENTRY_DSN' ) );
  const appInsightsConfigured = Boolean( Deno.env.get( 'APPLICATIONINSIGHTS_CONNECTION_STRING' ) );

  // Log missing provider configuration at startup so it is visible in Supabase
  // Function logs without requiring an authenticated health probe.
  if ( !emailConfigured ) {
    console.warn( '[health] Email provider not configured — set RESEND_API_KEY + RESEND_FROM_EMAIL or SENDGRID_API_KEY + SENDGRID_FROM_EMAIL in Vercel env vars' );
  }
  if ( !twilioVerifyConfigured ) {
    console.warn( '[health] Twilio Verify not configured — set TWILIO_ACCOUNT_SID, TWILIO_VERIFY_SERVICE_SID, and a complete API Key pair or TWILIO_AUTH_TOKEN in Supabase Edge Function Secrets' );
  }
  if ( !twilioSmsFallbackConfigured ) {
    console.warn( '[health] Twilio SMS fallback not configured — set TWILIO_MESSAGING_SERVICE_SID or TWILIO_SMS_FROM in Supabase Edge Function Secrets' );
  }
  if ( !twilioWebhookConfigured ) {
    console.warn( '[health] Twilio delivery callbacks not configured — set TWILIO_AUTH_TOKEN and TWILIO_WEBHOOK_PUBLIC_URL in Supabase Edge Function Secrets' );
  }
  if ( !sentryConfigured ) {
    console.warn( '[health] Sentry DSN not configured — set SENTRY_DSN in Vercel env vars to enable server-side error capture' );
  }
  if ( !appInsightsConfigured ) {
    console.warn( '[health] App Insights not configured — set APPLICATIONINSIGHTS_CONNECTION_STRING in Vercel env vars' );
  }

  if ( !RUNTIME_ADMIN_ENABLED || !hasWorkerAccess( request ) ) {
    return json( publicPayload );
  }

  return json( {
    ...publicPayload,
    runtimeAdminEnabled: true,
    twoFactor: {
      enabled: true,
      serverVerified: true,
    },
    communications: {
      resendConfigured: Boolean( deliveryEnv.resendApiKey && deliveryEnv.resendFromEmail ),
      sendgridConfigured: Boolean( deliveryEnv.sendgridApiKey && deliveryEnv.sendgridFromEmail ),
      emailConfigured,
      twilioConfigured,
      twilioVerifyConfigured: hasTwilioVerifyRuntime(),
      twilioSmsFallbackConfigured,
      twilioWebhookConfigured,
      workerSecretConfigured: Boolean( getWorkerSecret() ),
      webhookTokenConfigured: Boolean( deliveryEnv.communicationWebhookToken ),
    },
    payments: {
      stripeConfigured: Boolean( STRIPE_SECRET_KEY ),
      stripeWebhookConfigured: Boolean( STRIPE_WEBHOOK_SECRET ),
      cliqConfigured: Boolean( CLIQ_CHECKOUT_URL_TEMPLATE ),
      waselPlusPriceConfigured: Boolean( STRIPE_WASEL_PLUS_PRICE_ID ),
    },
    observability: {
      sentryConfigured,
      appInsightsConfigured,
    },
  } );
}
