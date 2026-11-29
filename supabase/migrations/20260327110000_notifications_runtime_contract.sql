-- Notifications are still part of the live web-app contract, but the
-- operating-model migration family does not create this table directly.
-- This migration creates or normalizes the runtime notifications table after
-- the canonical users/trips/bookings tables exist.

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  type text not null,
  title text not null,
  title_ar text,
  message text not null,
  message_ar text,
  metadata jsonb not null default '{}'::jsonb,
  read boolean not null default false,
  is_read boolean not null default false,
  read_at timestamptz,
  action_url text,
  related_booking_id uuid,
  related_trip_id uuid,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);
alter table public.notifications
  add column if not exists title_ar text,
  add column if not exists message_ar text,
  add column if not exists metadata jsonb not null default '{}'::jsonb,
  add column if not exists is_read boolean not null default false,
  add column if not exists action_url text,
  add column if not exists related_booking_id uuid,
  add column if not exists related_trip_id uuid,
  add column if not exists updated_at timestamptz not null default timezone('utc', now());
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'notifications'
      and column_name = 'data'
  ) then
    execute $sql$
      update public.notifications
      set metadata = coalesce(metadata, data, '{}'::jsonb)
      where metadata is null
         or metadata = '{}'::jsonb
    $sql$;
  end if;
end $$;
update public.notifications
set is_read = coalesce(is_read, read, false)
where is_read is distinct from coalesce(read, false);
-- Rebind legacy FKs to the canonical relational schema. Older baseline
-- migrations attached these columns to profiles/bookings(id)/trips(id), while
-- the production model uses users(id)/bookings(booking_id)/trips(trip_id).
DO $$
DECLARE
  constraint_record RECORD;
BEGIN
  FOR constraint_record IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.notifications'::regclass
      AND conname IN (
        'notifications_user_id_fkey',
        'notifications_related_booking_id_fkey',
        'notifications_related_trip_id_fkey'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I', constraint_record.conname);
  END LOOP;

  ALTER TABLE public.notifications
    ADD CONSTRAINT notifications_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE NOT VALID;
  ALTER TABLE public.notifications
    ADD CONSTRAINT notifications_related_booking_id_fkey
    FOREIGN KEY (related_booking_id) REFERENCES public.bookings(booking_id) ON DELETE SET NULL NOT VALID;
  ALTER TABLE public.notifications
    ADD CONSTRAINT notifications_related_trip_id_fkey
    FOREIGN KEY (related_trip_id) REFERENCES public.trips(trip_id) ON DELETE SET NULL NOT VALID;
END $$;

-- The legacy baseline used a narrower CHECK list than the runtime notification
-- contract. Type values are bounded/sanitized by the Edge Function.
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_type_check;

-- Authenticated clients can read/update only their own canonical user's
-- notifications. Creation remains service-role-only through the Edge Function.
DROP POLICY IF EXISTS "Users can view own notifications" ON public.notifications;
DROP POLICY IF EXISTS "Users can update own notifications" ON public.notifications;
DROP POLICY IF EXISTS notifications_select_own ON public.notifications;
DROP POLICY IF EXISTS notifications_update_own ON public.notifications;
CREATE POLICY notifications_select_own ON public.notifications
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = notifications.user_id
        AND u.auth_user_id = auth.uid()
    )
  );
CREATE POLICY notifications_insert_own ON public.notifications
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = notifications.user_id
        AND u.auth_user_id = auth.uid()
    )
  );
CREATE POLICY notifications_update_own ON public.notifications
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = notifications.user_id
        AND u.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = notifications.user_id
        AND u.auth_user_id = auth.uid()
    )
  );
create index if not exists idx_notifications_user_created_at
  on public.notifications (user_id, created_at desc);
create index if not exists idx_notifications_read
  on public.notifications (coalesce(is_read, read));
create index if not exists idx_notifications_type
  on public.notifications (type);
alter table public.notifications enable row level security;
drop trigger if exists trg_notifications_updated_at on public.notifications;
create trigger trg_notifications_updated_at
before update on public.notifications
for each row execute function public.set_updated_at();
