/**
 * Edge function tests — webhooks handler, unconfigured-secret paths
 *
 * Run with:
 *   npm run test:edge
 *
 * `_handlers/shared.ts` reads every secret at module scope, so the environment is
 * frozen on first import. These cases need the secrets *absent*, which is
 * incompatible with the signature suites in `webhooks.test.ts` sharing one module
 * graph. `scripts/run-edge-tests.mjs` executes each suite in a separate process,
 * so keeping them in a separate file makes the cases meaningful instead of
 * order-dependent.
 */

import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

for (
  const key of [
    'TWILIO_AUTH_TOKEN',
    'TWILIO_WEBHOOK_SIGNING_SECRET',
    'STRIPE_WEBHOOK_SECRET',
    'CLIQ_WEBHOOK_SECRET',
    'JOPACC_WEBHOOK_SECRET',
    'SUPABASE_AUTH_HOOK_SEND_SMS_SECRET',
    'SEND_SMS_HOOK_SECRET',
  ]
) {
  Deno.env.delete(key);
}

// A custom app secret is not a Twilio webhook signing key. Twilio signatures
// must be validated with the Account Auth Token, even when REST calls use API keys.
Deno.env.set('TWILIO_AUTH_TOKEN', 'test-account-auth-token');
Deno.env.set('TWILIO_WEBHOOK_SIGNING_SECRET', 'different-unrelated-secret');

function makeRequest(path: string, body: string): Request {
  return new Request(`https://example.supabase.co/functions/v1/webhooks${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
}

const { handleStripeWebhook, handleCliqWebhook, handleSendSmsHook, handleTwilioWebhook } = await import(
  '../make-server-0b1f4071/_handlers/webhooks.ts'
);

Deno.test('handleStripeWebhook — 503 when secret not configured', async () => {
  const res = await handleStripeWebhook(makeRequest('/payments/webhooks/stripe', '{}'));
  assertEquals(res.status, 503);
});

Deno.test('handleCliqWebhook — 503 when secret not configured', async () => {
  const res = await handleCliqWebhook(makeRequest('/payments/webhooks/cliq', '{}'));
  assertEquals(res.status, 503);
});

Deno.test('handleSendSmsHook — 503 when secret not configured', async () => {
  const res = await handleSendSmsHook(makeRequest('/auth/hooks/send-sms', '{"phone":"+962791234567","otp":"123456"}'));
  assertEquals(res.status, 503);
});

Deno.test('handleTwilioWebhook — rejects an unrelated TWILIO_WEBHOOK_SIGNING_SECRET alias', async () => {
  const url = 'https://example.supabase.co/functions/v1/webhooks/communications/webhooks/twilio';
  const params: Record<string, string> = { MessageStatus: 'delivered', AccountSid: 'ACtest' };
  const signed = Object.keys(params).sort().reduce((value, key) => value + key + params[key], url);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode('test-account-auth-token'),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signed));
  const signature = btoa(String.fromCharCode(...new Uint8Array(mac)));
  const request = new Request(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'x-twilio-signature': signature,
    },
    body: new URLSearchParams(params).toString(),
  });

  const response = await handleTwilioWebhook(request);
  assertEquals(response.status, 401);
});
