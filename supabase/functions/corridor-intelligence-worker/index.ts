import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { log } from '../_shared/logger.ts';

interface DemandAlertRow {
  alert_id: string;
  origin_city: string;
  destination_city: string;
  seats_needed: number | null;
  requested_date: string;
}

interface DriverAvailabilityRow {
  driver_id: string;
  is_online: boolean;
}

Deno.serve(async (req) => {
  log.info('corridor-intelligence-worker.request', { method: req.method });
  if (req.method !== 'POST' && req.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Missing Supabase configuration' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey);
  const today = new Date().toISOString().slice(0, 10);

  const { data: alerts, error: alertsError } = await admin
    .from('demand_alerts')
    .select('alert_id, origin_city, destination_city, seats_needed, requested_date')
    .eq('status', 'pending')
    .gte('requested_date', today)
    .limit(200);

  if (alertsError) {
    return new Response(JSON.stringify({ error: alertsError.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const corridorCounts = new Map<string, { from: string; to: string; alerts: number; seats: number }>();
  for (const row of (alerts ?? []) as DemandAlertRow[]) {
    const key = `${row.origin_city}->${row.destination_city}`;
    const current = corridorCounts.get(key) ?? {
      from: row.origin_city,
      to: row.destination_city,
      alerts: 0,
      seats: 0,
    };
    current.alerts += 1;
    current.seats += row.seats_needed ?? 1;
    corridorCounts.set(key, current);
  }

  const { data: onlineDrivers } = await admin
    .from('driver_availability')
    .select('driver_id, is_online')
    .eq('is_online', true)
    .limit(100);

  const rankedCorridors = Array.from(corridorCounts.values()).sort((a, b) => b.seats - a.seats);

  return new Response(
    JSON.stringify({
      ok: true,
      generatedAt: new Date().toISOString(),
      onlineDrivers: ((onlineDrivers ?? []) as DriverAvailabilityRow[]).length,
      corridors: rankedCorridors,
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    },
  );
});
