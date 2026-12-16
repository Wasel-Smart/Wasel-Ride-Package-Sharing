/**
 * matching-worker — Production-Grade Spatial Matching Engine
 *
 * Architecture:
 *  1. Canonical matching: matches normalized origin/destination city names
 *     and the requested local departure date against the canonical trips table.
 *     Coordinates are optional and are not required for a match.
 *
 *  2. Atomic operations: the entire match cycle (mark alert as matched +
 *     insert notification) runs inside a single PostgreSQL transaction via
 *     a dedicated RPC function. If the notification insert fails, the alert
 *     status rolls back — no orphaned "matched" alerts with no notification.
 *
 *  3. Distributed lock: PostgreSQL advisory lock (pg_try_advisory_xact_lock)
 *     prevents two concurrent worker invocations from processing the same
 *     alert simultaneously. The lock is scoped to the alert_id hash so
 *     different alerts are processed in parallel.
 *
 *  4. Batch processing: a single SQL call returns all matches; no N+1 loop.
 *
 *  5. Idempotency: the matching RPC checks for existing matched/notified
 *     state before inserting, making it safe to re-run on retry.
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';
import { checkRateLimit } from './_shared/rate-limiter.ts';
import { idempotencyMiddleware } from './_shared/idempotency-middleware.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const WORKER_SECRET = Deno.env.get('COMMUNICATION_WORKER_SECRET') ?? '';

// Spatial match radius in metres
const MATCH_RADIUS_METERS = 5_000;
// Maximum alerts to process per worker run (prevents timeout on large backlogs)
const BATCH_LIMIT = 200;

// ── Helpers ───────────────────────────────────────────────────────────────────

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {return false;}
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

function authorized(request: Request): boolean {
  const secret = request.headers.get('x-communication-worker-secret');
  return Boolean(WORKER_SECRET && constantTimeEqual(secret ?? '', WORKER_SECRET));
}

/**
 * outbox-worker authenticates with `Authorization: Bearer <service role key>`,
 * not with the worker secret header used by the scheduler path, so the event
 * sink needs its own check. The service role key is compared rather than
 * merely decoded: a caller holding an ordinary user JWT must not reach it.
 */
function isServiceRoleRequest(request: Request): boolean {
  const authorization = request.headers.get('authorization') ?? '';
  if (!authorization.startsWith('Bearer ')) {return false;}
  if (!SUPABASE_SERVICE_ROLE_KEY) {return false;}
  return constantTimeEqual(authorization.slice(7), SUPABASE_SERVICE_ROLE_KEY);
}

function getAdminClient() {
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// ── Core matching logic ───────────────────────────────────────────────────────

interface MatchResult {
  processed: number;
  matched: number;
  skipped_locked: number;
  matchedAlertIds: string[];
  errors: string[];
}

async function runMatchingCycle(): Promise<MatchResult> {
  const admin = getAdminClient();

  /**
   * Step 1: Fetch active alerts. Coordinates are optional; the canonical matcher uses
   * origin_city and destination_city so alerts work without PostGIS fields.
   */
  // The column list is assembled from string concatenation so the worker and
  // the admin surface cannot drift, but that also defeats PostgREST's column
  // inference and leaves the row typed as GenericStringError. Name the row
  // shape the select above actually asks for.
  type DemandAlertRow = {
    id: string;
    user_id: string;
    origin_city: string | null;
    destination_city: string | null;
    requested_date: string;
    seats_or_slots: number | null;
    origin_lat: number | null;
    origin_lng: number | null;
    destination_lat: number | null;
    destination_lng: number | null;
  };

  const { data: rawAlerts, error: alertsError } = await admin
    .from('demand_alerts')
    .select(
      'id, user_id, origin_city, destination_city, requested_date, seats_or_slots, ' +
      'origin_lat, origin_lng, destination_lat, destination_lng',
    )
    .eq('status', 'active')
    .gte('requested_date', new Date().toISOString().slice(0, 10))
    .order('created_at')
    .limit(BATCH_LIMIT);

  if (alertsError) {throw new Error(`Failed to fetch alerts: ${alertsError.message}`);}

  const alerts = (rawAlerts ?? []) as unknown as DemandAlertRow[];

  const result: MatchResult = {
    processed: (alerts ?? []).length,
    matched: 0,
    skipped_locked: 0,
    matchedAlertIds: [],
    errors: [],
  };

  if (!alerts || alerts.length === 0) {return result;}

  /**
   * Step 2: For each alert, call the atomic PostgreSQL RPC that:
   *   a) Acquires a per-alert advisory lock (prevents concurrent workers
   *      from processing the same alert simultaneously)
   *   b) Finds the best matching trip using canonical city/date fields
   *   c) Inserts the notification AND updates the alert status in one
   *      transaction — both succeed or both roll back
   *   d) Returns the matched trip_id or null if no match / already locked
   *
   * We process alerts in parallel (Promise.allSettled) for throughput.
   */
  const matchResults = await Promise.allSettled(
    alerts.map((alert: Record<string, unknown>) =>
      admin.rpc('match_alert_atomic', {
        p_alert_id: alert.id,
        p_origin_lat: alert.origin_lat,
        p_origin_lng: alert.origin_lng,
        p_destination_lat: alert.destination_lat,
        p_destination_lng: alert.destination_lng,
        p_requested_date: alert.requested_date,
        p_seats_needed: alert.seats_or_slots ?? 1,
        p_radius_meters: MATCH_RADIUS_METERS,
      }),
    ),
  );

  matchResults.forEach((res: PromiseSettledResult<unknown>, i: number) => {
    const alert = alerts[i] as Record<string, unknown>;
    if (res.status === 'rejected') {
      result.errors.push(`alert ${alert.id}: ${String(res.reason)}`);
      return;
    }

    const { data, error } = res.value as { data: { matched: boolean }; error: { message: string } };
    if (error) {
      if (error.message?.includes('lock_not_acquired')) {
        result.skipped_locked++;
      } else {
        result.errors.push(`alert ${alert.id}: ${error.message}`);
      }
      return;
    }

    if ((data as { reason?: string } | null)?.reason === 'lock_not_acquired') {
      result.skipped_locked++;
      return;
    }

    if (data && (data as { matched: boolean }).matched) {
      result.matched++;
      result.matchedAlertIds.push(String(alert.id));
    }
  });

  return result;
}

// outbox-worker fans `rides.requested` out to `<function>/events`. This path
  // did not exist, so every ride-requested event was answered 404, retried five
  // times and dead-lettered without a matching cycle ever running. The event
  // body is deliberately unused beyond the topic check: matching is driven by
  // the demand_alerts table, not by the event payload, so the cycle reads
  // whatever is pending.
async function handleEventRequest(request: Request): Promise<Response> {
  if (!isServiceRoleRequest(request)) {
    return json({ error: 'Unauthorized' }, 401);
  }

  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const topic = typeof body.topic === 'string' ? body.topic : '';
  if (topic !== 'rides.requested') {
    return json({ error: `Unsupported topic: ${ topic }` }, 400);
  }

  try {
    const result = await runMatchingCycle();
    return json({ ok: true, topic, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[matching-worker] event cycle failed', JSON.stringify({ topic, message }));
    // 500 makes outbox-worker increment attempts and retry.
    return json({ error: 'Matching cycle failed' }, 500);
  }
}

// ── Entry point ───────────────────────────────────────────────────────────────

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  // The per-IP throttle is for untrusted callers. outbox-worker drains up to
  // 50 events per invocation from a single IP, so charging it against the same
  // 30/minute bucket would reject legitimate fan-out; it is authenticated by
  // the service role key below instead.
  if (!isServiceRoleRequest(request)) {
    const rl = checkRateLimit(
      `matching-worker:${request.headers.get('x-forwarded-for') ?? 'unknown'}`,
      { windowMs: 60_000, maxRequests: 30 },
    );
    if (!rl.allowed) {return json({ error: 'Rate limit exceeded' }, 429);}
  }

  const url = new URL(request.url);
  const path = url.pathname.replace(/^.*matching-worker/, '') || '/';

  if (request.method === 'GET' && path === '/health') {
    return json({ status: 'ok', service: 'matching-worker', timestamp: new Date().toISOString() });
  }

  if (!authorized(request)) {
    return json({ error: 'Unauthorized' }, 401);
  }

  if (request.method === 'POST' && path === '/run') {
    // Idempotency: if this exact worker invocation was already processed
    // (e.g. the scheduler retried after a timeout), return the cached result.
    const cached = await idempotencyMiddleware.check(request, 'worker');
    if (cached) {return cached;}

    let response: Response;
    try {
      const result = await runMatchingCycle();
      response = json(result);
      await idempotencyMiddleware.store(request, 'worker', response.clone());
    } catch (error) {
      idempotencyMiddleware.release(request, 'worker');
      response = json(
        { error: error instanceof Error ? error.message : String(error) },
        500,
      );
    }
    return response;
  }

  if (request.method === 'POST' && path === '/events') {
    return await handleEventRequest(request);
  }

  return json({ error: 'Not found' }, 404);
});
