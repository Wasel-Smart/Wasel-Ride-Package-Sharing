-- Package request tables are written only by trusted Edge Functions.
-- Trips gain an explicit opt-in and slot count; existing trips remain ineligible.
begin;

do $$
begin
  if to_regclass('public.packages') is not null then
    raise exception 'public.packages already exists; inspect its schema before applying this migration';
  end if;
  if to_regclass('public.package_events') is not null then
    raise exception 'public.package_events already exists; inspect its schema before applying this migration';
  end if;
end
$$;

alter table public.trips
  add column allow_packages boolean not null default false,
  add column package_slots_remaining integer not null default 0,
  add constraint trips_package_slots_nonnegative check (package_slots_remaining >= 0);

create table public.packages (
  package_id uuid primary key default gen_random_uuid(),
  tracking_number text not null unique,
  qr_code text,
  sender_id uuid not null references public.users(id) on delete restrict,
  carrier_id uuid references public.profiles(id) on delete set null,
  trip_id uuid references public.trips(id) on delete set null,
  receiver_name text not null default 'Recipient',
  receiver_phone text not null default 'Not provided',
  origin_name text not null,
  origin_location geography(point, 4326),
  destination_name text not null,
  destination_location geography(point, 4326),
  size text not null default 'medium' check (size in ('small', 'medium', 'large', 'xlarge')),
  weight_kg numeric(8,2) not null default 0 check (weight_kg >= 0 and weight_kg <= 100),
  description text not null default '',
  declared_value numeric(12,2) not null default 0 check (declared_value >= 0),
  fragile boolean not null default false,
  package_type text not null default 'delivery' check (package_type in ('delivery', 'return')),
  delivery_fee numeric(12,3) not null default 0 check (delivery_fee >= 0),
  fee_amount numeric(12,3) not null default 0 check (fee_amount >= 0),
  platform_fee numeric(12,3) not null default 0 check (platform_fee >= 0),
  driver_earning numeric(12,3) not null default 0 check (driver_earning >= 0),
  status text not null default 'posted'
    check (status in ('posted', 'matched', 'assigned', 'picked_up', 'in_transit', 'out_for_delivery', 'delivered', 'returned', 'cancelled', 'disputed')),
  escrow_status text not null default 'pending'
    check (escrow_status in ('pending', 'escrowed', 'released', 'refunded')),
  pickup_verification_code text,
  delivery_verification_code text,
  pickup_verified boolean not null default false,
  delivery_verified boolean not null default false,
  pickup_verified_at timestamptz,
  delivery_verified_at timestamptz,
  pickup_photo text,
  delivery_photo text,
  current_location text,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.package_events (
  event_id uuid primary key default gen_random_uuid(),
  package_id uuid not null references public.packages(package_id) on delete cascade,
  event_type text not null,
  event_status text,
  notes text,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index packages_sender_created_idx on public.packages(sender_id, created_at desc);
create index packages_carrier_created_idx on public.packages(carrier_id, created_at desc);
create index packages_trip_id_idx on public.packages(trip_id);
create index package_events_package_created_idx on public.package_events(package_id, created_at desc);
create index trips_package_available_idx on public.trips(status, package_slots_remaining)
  where allow_packages = true and deleted_at is null;

alter table public.packages enable row level security;
alter table public.package_events enable row level security;

revoke all on table public.packages, public.package_events from public, anon, authenticated;
grant select, insert, update, delete on table public.packages to service_role;
grant insert on table public.package_events to service_role;

comment on table public.packages is 'Package requests; client access is mediated by authenticated Edge Functions.';
comment on table public.package_events is 'Append-only package lifecycle events; writes are restricted to trusted server workflows.';
comment on column public.trips.allow_packages is 'Explicit trip owner opt-in for package carriage; defaults off.';
comment on column public.trips.package_slots_remaining is 'Remaining package capacity reserved atomically by trusted package service.';

commit;
