import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { proxyLegacyPhoneRequest } from '../phone-service/compat.ts';

Deno.test('legacy phone send URL delegates to canonical Trust Center start handler', async () => {
  let calledUrl = '';
  let sentBody: Record<string, unknown> = {};
  let forwardedAuthorization = '';
  const request = new Request('https://project.supabase.co/functions/v1/phone-service/phone/send-code', {
    method: 'POST',
    headers: {
      authorization: 'Bearer test-user-token',
      apikey: 'public-key',
      'x-csrf-token': 'csrf-token',
      origin: 'https://www.wasel14.online',
    },
    body: JSON.stringify({ phone: '+962791234567' }),
  });

  const response = await proxyLegacyPhoneRequest(request, 'https://project.supabase.co/', async (input, init) => {
    calledUrl = String(input);
    sentBody = JSON.parse(String(init?.body));
    forwardedAuthorization = new Headers(init?.headers).get('authorization') ?? '';
    return Response.json({ started: true, phoneNumber: '+962791234567' }, { status: 202 });
  });

  assertEquals(calledUrl, 'https://project.supabase.co/functions/v1/make-server-0b1f4071/v1/trust/phone/start');
  assertEquals(sentBody, { phoneNumber: '+962791234567' });
  assertEquals(forwardedAuthorization, 'Bearer test-user-token');
  assertEquals(response.status, 202);
  assertEquals(await response.json(), {
    started: true,
    phoneNumber: '+962791234567',
    success: true,
    message: 'Verification code sent.',
  });
});

Deno.test('legacy phone verification delegates confirmation without trusting the submitted phone', async () => {
  let calledUrl = '';
  let sentBody: Record<string, unknown> = {};
  const request = new Request('https://project.supabase.co/functions/v1/phone-service/phone/verify-code', {
    method: 'POST',
    headers: { authorization: 'Bearer test-user-token', 'x-csrf-token': 'csrf-token' },
    body: JSON.stringify({ phone: '+962790000000', code: '123456' }),
  });

  const response = await proxyLegacyPhoneRequest(request, 'https://project.supabase.co', async (input, init) => {
    calledUrl = String(input);
    sentBody = JSON.parse(String(init?.body));
    return Response.json({ verified: true, phoneNumber: '+962791234567' });
  });

  assertEquals(calledUrl, 'https://project.supabase.co/functions/v1/make-server-0b1f4071/v1/trust/phone/confirm');
  assertEquals(sentBody, { code: '123456' });
  assertEquals(response.status, 200);
  assertEquals(await response.json(), {
    verified: true,
    phoneNumber: '+962791234567',
    success: true,
    message: 'Phone number verified.',
  });
});

Deno.test('legacy phone adapter retains canonical errors and rejects unknown routes', async () => {
  const failedRequest = new Request('https://project.supabase.co/functions/v1/phone-service/phone/send-code', {
    method: 'POST',
    body: JSON.stringify({ phone: 'bad' }),
  });
  const failed = await proxyLegacyPhoneRequest(failedRequest, 'https://project.supabase.co', async () =>
    Response.json({ error: 'Enter a valid E.164 phone number.' }, { status: 400 }),
  );
  assertEquals(failed.status, 400);
  assertEquals((await failed.json()).error, 'Enter a valid E.164 phone number.');

  const missing = await proxyLegacyPhoneRequest(
    new Request('https://project.supabase.co/functions/v1/phone-service/phone/other', { method: 'POST' }),
    'https://project.supabase.co',
  );
  assertEquals(missing.status, 404);
});
