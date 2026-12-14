const CANONICAL_PHONE_ROUTE = '/functions/v1/make-server-0b1f4071/v1/trust/phone';

type Fetcher = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

function json(data: unknown, status: number): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

/**
 * Backward-compatible adapter for the old phone-service URLs. All OTP creation,
 * verification, rate limiting, and profile writes now happen in make-server's
 * canonical Trust Center handlers.
 */
export async function proxyLegacyPhoneRequest(
  request: Request,
  supabaseUrl: string,
  fetcher: Fetcher = fetch,
): Promise<Response> {
  const path = new URL(request.url).pathname.replace(/^.*phone-service/, '') || '/';
  const isStart = request.method === 'POST' && path === '/phone/send-code';
  const isConfirm = request.method === 'POST' && path === '/phone/verify-code';
  if (!isStart && !isConfirm) {
    return json({ error: 'Not found', service: 'phone-service' }, 404);
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'A valid JSON body is required.' }, 400);
  }

  const headers = new Headers({ 'Content-Type': 'application/json' });
  for (const name of ['authorization', 'apikey', 'x-csrf-token', 'origin', 'x-client-info']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  try {
    const baseUrl = supabaseUrl.trim().replace(/\/$/, '');
    if (!baseUrl) return json({ error: 'Phone verification is temporarily unavailable.' }, 503);

    const response = await fetcher(`${baseUrl}${CANONICAL_PHONE_ROUTE}/${isStart ? 'start' : 'confirm'}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(isStart
        ? { phoneNumber: String(body.phone ?? '') }
        : { code: String(body.code ?? '') }),
    });
    const payload = await response.json().catch(() => ({}));

    if (!response.ok) return json(payload, response.status);
    // Strip devCode before forwarding: it must never reach the client over the wire,
    // even when PHONE_OTP_DEV_MODE is on. Read the code from edge function logs instead.
    const safePayload = { ...(payload as Record<string, unknown>) };
    delete safePayload.devCode;
    return json(
      isStart
        ? { ...safePayload, success: true, message: 'Verification code sent.' }
        : { ...safePayload, success: true, message: 'Phone number verified.' },
      response.status,
    );
  } catch {
    return json({ error: 'Phone verification is temporarily unavailable. Please try again.' }, 502);
  }
}
