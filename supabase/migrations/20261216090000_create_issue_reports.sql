-- Issue reports: submitted by riders/drivers about a trip or booking.
create table if not exists public.issue_reports (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  booking_id    uuid references public.bookings(id) on delete set null,
  issue_type    text not null check (char_length(issue_type) between 1 and 200),
  description   text check (char_length(description) <= 2000),
  status        text not null default 'open' check (status in ('open', 'in_review', 'resolved', 'dismissed')),
  resolved_by   uuid references auth.users(id) on delete set null,
  resolved_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

alter table public.issue_reports enable row level security;

-- Users can insert their own reports; they cannot read others'.
create policy "Users can submit reports"
  on public.issue_reports for insert
  with check (auth.uid() = user_id);

create policy "Users can read own reports"
  on public.issue_reports for select
  using (auth.uid() = user_id);

-- Admins (service role) can read and update everything — enforced server-side via service key.

create index if not exists issue_reports_user_id_idx    on public.issue_reports(user_id);
create index if not exists issue_reports_booking_id_idx on public.issue_reports(booking_id);
create index if not exists issue_reports_status_idx     on public.issue_reports(status);

-- Keep updated_at current automatically.
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;

drop trigger if exists issue_reports_updated_at on public.issue_reports;
create trigger issue_reports_updated_at
  before update on public.issue_reports
  for each row execute function public.set_updated_at();
