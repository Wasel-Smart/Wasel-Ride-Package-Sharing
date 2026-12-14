-- Migration: 20261214000000_vendor_risk_and_security_alerts
-- Creates persistence tables for vendor risk management (gap 4) and
-- security alerting (gap 5). Admin/operator read-only via RLS.

-- ── Vendor risk ───────────────────────────────────────────────────────────────

create table if not exists public.vendor_risk (
  id                 text        primary key,
  name               text        not null,
  purpose            text        not null,
  data_categories    text[]      not null default '{}',
  risk_level         text        not null check (risk_level in ('critical', 'high', 'medium', 'low')),
  status             text        not null default 'active' check (status in ('active', 'under-review', 'suspended', 'terminated')),
  dpa_signed_at      timestamptz null,
  last_reviewed_at   timestamptz null,
  next_review_due    timestamptz not null,
  review_period_days integer     not null default 90,
  certifications     text[]      not null default '{}',
  contacts           jsonb       not null default '[]',
  incidents          jsonb       not null default '[]',
  created_at         timestamptz not null default timezone('utc', now()),
  updated_at         timestamptz not null default timezone('utc', now())
);

create index if not exists vendor_risk_severity_idx
  on public.vendor_risk (risk_level, status);

create index if not exists vendor_risk_next_review_idx
  on public.vendor_risk (next_review_due)
  where status = 'active';

alter table public.vendor_risk enable row level security;

drop policy if exists vendor_risk_admin_select on public.vendor_risk;
create policy vendor_risk_admin_select
  on public.vendor_risk
  for select
  to authenticated
  using (
    exists (
      select 1 from public.users
      where auth_user_id::text = auth.uid()::text
        and role in ('admin', 'operator')
    )
  );

-- ── Security alerts ───────────────────────────────────────────────────────────

create table if not exists public.security_alerts (
  id             uuid        primary key default gen_random_uuid(),
  severity       text        not null check (severity in ('info', 'warning', 'critical')),
  title          text        not null,
  description    text        not null,
  context        jsonb       not null default '{}',
  trace_id       text        null,
  user_id        uuid        null references public.users(id) on delete set null,
  acknowledged   boolean     not null default false,
  resolved_at    timestamptz null,
  created_at     timestamptz not null default timezone('utc', now())
);

create index if not exists security_alerts_severity_created_idx
  on public.security_alerts (severity, created_at desc);

create index if not exists security_alerts_resolved_idx
  on public.security_alerts (resolved_at)
  where resolved_at is null;

alter table public.security_alerts enable row level security;

drop policy if exists security_alerts_admin_select on public.security_alerts;
create policy security_alerts_admin_select
  on public.security_alerts
  for select
  to authenticated
  using (
    exists (
      select 1 from public.users
      where auth_user_id::text = auth.uid()::text
        and role in ('admin', 'operator')
    )
  );

-- Service role (edge functions) may insert alerts
drop policy if exists security_alerts_service_insert on public.security_alerts;
create policy security_alerts_service_insert
  on public.security_alerts
  for insert
  to service_role
  with check (true);
