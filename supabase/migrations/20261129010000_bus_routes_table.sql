-- bus_routes table
-- Stores official and operator-submitted bus routes so the app reads live data
-- instead of a hardcoded static array in jordanBusNetwork.ts.
-- The static array remains as a client-side fallback when Supabase is unreachable.

begin;

create table if not exists public.bus_routes (
  route_id          text primary key,
  from_city         text not null,
  to_city           text not null,
  departure_time    text not null,
  arrival_time      text not null,
  price_jod         numeric(8,3) not null default 0,
  seats_available   integer not null default 0,
  company           text not null default 'JETT',
  amenities         text[] not null default '{}',
  color             text not null default '#00E5FF',
  via_stops         text[] not null default '{}',
  duration          text not null default '',
  frequency         text not null default '',
  punctuality       text not null default '',
  pickup_point      text not null default '',
  dropoff_point     text not null default '',
  departure_times   text[] not null default '{}',
  schedule_days     text not null default 'Daily',
  service_level     text not null default 'Standard',
  summary           text not null default '',
  data_source       text not null default 'official',
  source_url        text,
  last_verified_at  date,
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- Allow public read; only service-role may insert/update
alter table public.bus_routes enable row level security;

drop policy if exists "bus_routes_public_read" on public.bus_routes;
create policy "bus_routes_public_read"
  on public.bus_routes for select
  using (is_active = true);

-- Index for the most common query: from + to + is_active
create index if not exists idx_bus_routes_from_to
  on public.bus_routes (from_city, to_city)
  where is_active = true;

-- Seed with the existing official JETT routes
insert into public.bus_routes
  (route_id, from_city, to_city, departure_time, arrival_time, price_jod, seats_available,
   company, amenities, color, via_stops, duration, frequency, punctuality,
   pickup_point, dropoff_point, departure_times, schedule_days, service_level, summary,
   data_source, source_url, last_verified_at)
values
  ('jett-amman-aqaba-abdali','Amman','Aqaba','07:00','11:30',10,24,'JETT',
   ARRAY['AC','Reserved seats','Luggage'],'#00E5FF',ARRAY['Abdali'],
   '4h 30m','5 departures daily','Official JETT schedule',
   'Abdali Station','Aqaba Station',
   ARRAY['07:00','09:30','14:00','18:00','20:00'],'Daily','Standard',
   'Main Amman to Aqaba corridor from Abdali.',
   'official','https://www.jett.com.jo/en/schedule','2026-03-30'),
  ('jett-aqaba-amman-abdali','Aqaba','Amman','07:00','11:30',10,24,'JETT',
   ARRAY['AC','Reserved seats','Luggage'],'#00E5FF',ARRAY['Abdali'],
   '4h 30m','4 departures daily','Official JETT schedule',
   'Aqaba Station','Abdali Station',
   ARRAY['07:00','14:00','16:30','01:00'],'Daily','Standard',
   'Official Aqaba return service into central Amman.',
   'official','https://www.jett.com.jo/en/schedule','2026-03-30'),
  ('jett-amman-aqaba-tabarbour','Amman','Aqaba','07:30','12:00',10,24,'JETT',
   ARRAY['AC','Reserved seats','Luggage'],'#2060E8',ARRAY['Tabarbour'],
   '4h 30m','5 departures daily','Official JETT schedule',
   'North Station (Tabarbour)','Aqaba Station',
   ARRAY['07:30','11:30','14:30','17:00','18:30'],'Daily','Standard',
   'North-station departures for Aqaba throughout the day.',
   'official','https://www.jett.com.jo/en/schedule','2026-03-30'),
  ('jett-aqaba-amman-tabarbour','Aqaba','Amman','08:00','12:30',10,24,'JETT',
   ARRAY['AC','Reserved seats','Luggage'],'#2060E8',ARRAY['Tabarbour'],
   '4h 30m','6 departures daily','Official JETT schedule',
   'Aqaba Station','North Station (Tabarbour)',
   ARRAY['08:00','10:00','12:00','14:30','17:00','18:30'],'Daily','Standard',
   'Frequent Aqaba returns into North Amman.',
   'official','https://www.jett.com.jo/en/schedule','2026-03-30'),
  ('jett-amman-aqaba-7th','Amman','Aqaba','08:00','12:30',10,24,'JETT',
   ARRAY['AC','Reserved seats','Luggage'],'#72C70D',ARRAY['7th Circle'],
   '4h 30m','7 departures daily','Official JETT schedule',
   '7th Circle Station','Aqaba Station',
   ARRAY['08:00','10:00','12:00','15:00','17:30','19:00','20:30'],'Daily','Standard',
   'The densest Amman to Aqaba departure bank from 7th Circle.',
   'official','https://www.jett.com.jo/en/schedule','2026-03-30'),
  ('jett-amman-petra','Amman','Petra','07:00','10:30',11,24,'JETT',
   ARRAY['AC','Reserved seats','Luggage'],'#FF8A0B',ARRAY['Desert Highway'],
   '3h 30m','2 departures daily','Official JETT schedule',
   'Abdali Station','Petra Visitor Centre',
   ARRAY['07:00','09:00'],'Daily','Standard',
   'Direct JETT coach from Amman to Petra tourist hub.',
   'official','https://www.jett.com.jo/en/schedule','2026-03-30'),
  ('jett-amman-irbid','Amman','Irbid','06:00','07:30',2,30,'JETT',
   ARRAY['AC','Luggage'],'#00E5FF',ARRAY['North Jordan'],
   '1h 30m','Every 30 min','Official JETT schedule',
   'Tabarbour Station','Irbid North Station',
   ARRAY['06:00','06:30','07:00','07:30','08:00'],'Daily','Standard',
   'Frequent north-Jordan commuter link to Irbid.',
   'official','https://www.jett.com.jo/en/schedule','2026-03-30'),
  ('jett-amman-zarqa','Amman','Zarqa','05:30','06:30',1,30,'JETT',
   ARRAY['AC'],'#2060E8',ARRAY['East Amman'],
   '1h 00m','Every 20 min','Official JETT schedule',
   'Mahatta Station','Zarqa New Station',
   ARRAY['05:30','06:00','06:30','07:00'],'Daily','Standard',
   'High-frequency Amman–Zarqa commuter service.',
   'official','https://www.jett.com.jo/en/schedule','2026-03-30')
on conflict (route_id) do update set
  seats_available = excluded.seats_available,
  price_jod       = excluded.price_jod,
  updated_at      = now();

commit;