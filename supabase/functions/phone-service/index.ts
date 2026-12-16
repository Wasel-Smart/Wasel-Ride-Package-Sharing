import { proxyLegacyPhoneRequest } from './compat.ts';
import { log } from '../_shared/logger.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const APP_BASE_URL = (Deno.env.get('APP_BASE_URL') ?? 'https://wasel14.online').replace(/\/$/, '');
const ADDITIONAL_ALLOWED_ORIGINS = Deno.env.get('ALLOWED_ORIGINS') ?? '';
const ALLOW_LOCAL_ORIGINS = Deno.env.get('ALLOW_LOCAL_ORIGINS') === 'true';

const responseBaseHeaders = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-csrf-token',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
};

function resolveAllowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  try {
    const url = new URL(origin);
    if (url.origin === new URL(APP_BASE_URL).origin) return url.origin;
    if (ALLOW_LOCAL_ORIGINS && ['localhost', '127.0.0.1'].includes(url.hostname)) return url.origin;
    if (ADDITIONAL_ALLOWED_ORIGINS.split(',').map((value) => value.trim()).includes(url.origin)) return url.origin;
  } catch {
    // Invalid origins are not reflected in CORS headers.
  }
  return null;
}

function buildResponseHeaders(request: Request): Headers {
  const headers = new Headers(responseBaseHeaders);
  headers.set('Vary', 'Origin');
  const origin = resolveAllowedOrigin(request.headers.get('origin'));
  if (origin) headers.set('Access-Control-Allow-Origin', origin);
  return headers;
}

Deno.serve(async (request: Request) => {
  const headers = buildResponseHeaders(request);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });

  log.info('phone-service.request', { method: request.method, path: new URL(request.url).pathname });
  let response: Response;
  if (new URL(request.url).pathname.endsWith('/health')) {
    response = new Response(JSON.stringify({ status: 'ok', service: 'phone-service', timestamp: new Date().toISOString() }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } else {
    response = await proxyLegacyPhoneRequest(request, SUPABASE_URL);
  }

  headers.forEach((value, key) => response.headers.set(key, value));
  return response;
});
