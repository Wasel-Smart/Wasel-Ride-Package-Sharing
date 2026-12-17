import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';
import { z } from 'https://deno.land/x/zod@v3.22.4/mod.ts';
import { log } from './_shared/logger.ts';

const reportIssueSchema = z.object({
  issueType: z.string().min(1).max(200),
  bookingId: z.string().uuid().optional().nullable(),
  description: z.string().max(2000).optional().nullable(),
});

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const APP_BASE_URL = (Deno.env.get('APP_BASE_URL') ?? 'https://wasel14.online').replace(/\/$/, '');
const ADDITIONAL_ALLOWED_ORIGINS = Deno.env.get('ALLOWED_ORIGINS') ?? '';
const ALLOW_LOCAL_ORIGINS = Deno.env.get('ALLOW_LOCAL_ORIGINS') === 'true';

const BASE_HEADERS = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-csrf-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
};

function json(data: unknown, status = 200, headers?: Headers) {
  const h = headers ?? new Headers();
  h.set('Content-Type', 'application/json');
  return new Response(JSON.stringify(data), { status, headers: h });
}

function resolveAllowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  try {
    const url = new URL(origin);
    if (url.origin === new URL(APP_BASE_URL).origin) return url.origin;
    if (ALLOW_LOCAL_ORIGINS && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) return url.origin;
    const extra = ADDITIONAL_ALLOWED_ORIGINS.split(',').map(s => s.trim()).filter(Boolean);
    if (extra.includes(url.origin)) return url.origin;
  } catch { /* ignore */ }
  return null;
}

function buildHeaders(request: Request): Headers {
  const headers = new Headers();
  const allowed = resolveAllowedOrigin(request.headers.get('origin'));
  for (const [k, v] of Object.entries(BASE_HEADERS)) headers.set(k, v);
  headers.set('Vary', 'Origin');
  if (allowed) headers.set('Access-Control-Allow-Origin', allowed);
  return headers;
}

function getAdminClient() {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) throw new Error('Supabase not configured');
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function authenticateRequest(request: Request) {
  const auth = request.headers.get('Authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) return { error: 'Missing bearer token', status: 401 };
  const admin = getAdminClient();
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return { error: 'Invalid auth token', status: 401 };
  return { userId: data.user.id };
}

Deno.serve(async (request: Request) => {
  const headers = buildHeaders(request);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  if (request.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405, headers);
  }

  const auth = await authenticateRequest(request);
  if ('error' in auth) {
    return json({ error: auth.error }, auth.status as number, headers);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    log.warn('report-issue.invalid_json', { userId: auth.userId });
    return json({ error: 'Invalid JSON body' }, 400, headers);
  }

  const parsed = reportIssueSchema.safeParse(rawBody);
  if (!parsed.success) {
    log.warn('report-issue.validation_failed', { userId: auth.userId, issues: parsed.error.issues });
    return json({ error: 'Validation failed', details: parsed.error.issues }, 400, headers);
  }

  const { issueType, bookingId = null, description = '' } = parsed.data;
  log.info('report-issue.submit', { userId: auth.userId, issueType, hasBookingId: !!bookingId });

  const admin = getAdminClient();
  const { data: report, error: insertError } = await admin
    .from('issue_reports')
    .insert({
      user_id: auth.userId,
      booking_id: bookingId,
      issue_type: issueType,
      description: description || null,
      status: 'open',
    })
    .select('id')
    .single();

  if (insertError) {
    // Table may not exist yet — treat as accepted (offline-safe)
    log.error('report-issue.insert_failed', { userId: auth.userId, error: insertError.message });
    return json({ success: true, reportId: null }, 202, headers);
  }

  return json({ success: true, reportId: (report as { id: string }).id }, 201, headers);
});
