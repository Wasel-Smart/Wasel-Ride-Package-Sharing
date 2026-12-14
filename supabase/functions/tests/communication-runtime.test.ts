import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  buildProviderStatusPatch,
  buildTwilioRequest,
  mapResendEventToStatus,
  mapTwilioStatusToLifecycle,
} from '../make-server-0b1f4071/_shared/communication-runtime.ts';

Deno.test('communication status mapping — Twilio intermediate states stay processing', () => {
  assertEquals(mapTwilioStatusToLifecycle('sending'), 'processing');
  assertEquals(mapTwilioStatusToLifecycle('delivered'), 'delivered');
  assertEquals(mapTwilioStatusToLifecycle('undelivered'), 'failed');
});

Deno.test('communication status mapping — Resend maps delivery and failure events', () => {
  assertEquals(mapResendEventToStatus('email.delivered'), 'delivered');
  assertEquals(mapResendEventToStatus('email.bounced'), 'failed');
  assertEquals(mapResendEventToStatus('email.sent'), 'sent');
});

Deno.test('communication callback patch preserves the provider lifecycle state', () => {
  assertEquals(buildProviderStatusPatch(
    'processing',
    'sending',
    { id: 'provider-event-1' },
    '2026-12-14T10:00:00.000Z',
  ), {
    delivery_status: 'processing',
    provider_response: { id: 'provider-event-1' },
    updated_at: '2026-12-14T10:00:00.000Z',
  });
  assertEquals(buildProviderStatusPatch(
    'delivered',
    'delivered',
    {},
    '2026-12-14T10:00:00.000Z',
  ), {
    delivery_status: 'delivered',
    provider_response: {},
    updated_at: '2026-12-14T10:00:00.000Z',
    delivered_at: '2026-12-14T10:00:00.000Z',
  });
  assertEquals(buildProviderStatusPatch(
    'failed',
    'bounced',
    {},
    '2026-12-14T10:00:00.000Z',
  ), {
    delivery_status: 'failed',
    provider_response: {},
    updated_at: '2026-12-14T10:00:00.000Z',
    failed_at: '2026-12-14T10:00:00.000Z',
    error_message: 'bounced',
  });
});

const TWILIO_CALLBACK_URL =
  'https://abkppuprydocccriuitk.supabase.co/functions/v1/webhooks/communications/webhooks/twilio';

Deno.test('buildTwilioRequest — uses the configured public Twilio callback URL exactly', () => {
  const request = buildTwilioRequest(
    {
      delivery_id: 'delivery_test_1',
      channel: 'sms',
      destination: '+962791234567',
      subject: null,
      payload: { body: 'Wasel test notification' },
      provider_name: 'twilio',
      external_reference: null,
      attempts_count: 0,
    },
    {
      twilioAccountSid: `AC${'1'.repeat(32)}`,
      twilioApiKeySid: `SK${'2'.repeat(32)}`,
      twilioApiKeySecret: 'test-api-key-secret',
      twilioMessagingServiceSid: `MG${'3'.repeat(32)}`,
      twilioWebhookPublicUrl: TWILIO_CALLBACK_URL,
      functionBaseUrl: 'https://example.supabase.co/functions/v1/make-server-0b1f4071',
    },
  );

  const params = new URLSearchParams(String(request.init.body));
  assertEquals(params.get('StatusCallback'), TWILIO_CALLBACK_URL);
  assertEquals(new URL(params.get('StatusCallback')!).search, '');
  assertEquals(params.get('MessagingServiceSid'), `MG${'3'.repeat(32)}`);
});

Deno.test('buildTwilioRequest — keeps the legacy inferred callback free of query tokens', () => {
  const request = buildTwilioRequest(
    {
      delivery_id: 'delivery_test_2',
      channel: 'sms',
      destination: '+962791234567',
      subject: null,
      payload: { body: 'Wasel test notification' },
      provider_name: 'twilio',
      external_reference: null,
      attempts_count: 0,
    },
    {
      twilioAccountSid: `AC${'1'.repeat(32)}`,
      twilioApiKeySid: `SK${'2'.repeat(32)}`,
      twilioApiKeySecret: 'test-api-key-secret',
      twilioMessagingServiceSid: `MG${'3'.repeat(32)}`,
      functionBaseUrl: 'https://example.supabase.co/functions/v1/make-server-0b1f4071',
    },
  );

  const params = new URLSearchParams(String(request.init.body));
  const callback = params.get('StatusCallback');
  assertEquals(callback, 'https://example.supabase.co/functions/v1/make-server-0b1f4071/communications/webhooks/twilio');
  assertEquals(new URL(callback!).search, '');
});
