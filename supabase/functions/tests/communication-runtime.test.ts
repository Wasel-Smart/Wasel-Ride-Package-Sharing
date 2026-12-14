import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  buildProviderStatusPatch,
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
