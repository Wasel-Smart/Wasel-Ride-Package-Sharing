begin;

alter table public.spatial_ref_sys enable row level security;

revoke all on table public.spatial_ref_sys from public, anon, authenticated;
grant select on table public.spatial_ref_sys to anon, authenticated;

drop policy if exists spatial_ref_sys_read_all on public.spatial_ref_sys;
create policy spatial_ref_sys_read_all
  on public.spatial_ref_sys
  for select
  to anon, authenticated
  using (true);

commit;
