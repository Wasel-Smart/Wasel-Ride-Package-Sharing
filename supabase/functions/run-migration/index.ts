import { Client } from 'https://deno.land/x/postgres@v0.19.3/mod.ts';

const SUPABASE_DB_URL = Deno.env.get('SUPABASE_DB_URL') ?? '';

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

async function runMigration() {
  if (!SUPABASE_DB_URL) {
    return json({ error: 'SUPABASE_DB_URL not configured' }, 500);
  }

  const sql = `
    ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
    ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS vehicle_make TEXT;
    ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS vehicle_model TEXT;
    ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS notes TEXT;
    ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS departure_date DATE;
    
    CREATE INDEX IF NOT EXISTS idx_trips_deleted_at ON public.trips(deleted_at) WHERE deleted_at IS NULL;
    
    DROP POLICY IF EXISTS trips_public_open_select ON public.trips;
    CREATE POLICY trips_public_open_select ON public.trips
      FOR SELECT USING (
        trip_status IN ('open', 'booked', 'in_progress')
        AND deleted_at IS NULL
        OR public.is_admin()
        OR EXISTS (
          SELECT 1 FROM public.drivers d
          WHERE d.driver_id = trips.driver_id
            AND d.user_id = public.current_user_id()
        )
      );
  `;

  const client = new Client(SUPABASE_DB_URL);
  try {
    await client.connect();
    await client.queryObject(sql);
    await client.end();
    return json({ success: true, message: 'Migration executed successfully' });
  } catch (error) {
    await client.end().catch(() => {});
    return json({ error: error.message, stack: error.stack }, 500);
  }
}

Deno.serve(async (request: Request) => {
  const url = new URL(request.url);
  // Path format: /functions/v1/run-migration or /functions/v1/run-migration/run-migration
  const path = url.pathname.replace('/functions/v1/run-migration', '') || '/';
  
  if ((path === '/' || path === '/run-migration') && request.method === 'POST') {
    return await runMigration();
  }
  
  return json({ error: 'Not found', path: url.pathname, cleanedPath: path }, 404);
});