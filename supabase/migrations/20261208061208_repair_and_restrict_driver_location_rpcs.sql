begin;

create or replace function public.find_nearby_drivers(
  user_lat double precision,
  user_lng double precision,
  radius_km double precision default 10
)
returns table (
  driver_id uuid, vehicle_id uuid, distance_km double precision, rating numeric,
  total_trips integer, vehicle_type text, vehicle_make text, vehicle_model text,
  vehicle_color text, license_plate text, current_lat double precision, current_lng double precision
)
language plpgsql stable security invoker
set search_path to 'pg_catalog', 'public', 'extensions', 'pg_temp'
as $function$
begin
  if user_lat is null or user_lng is null or radius_km is null
     or user_lat not between -90 and 90
     or user_lng not between -180 and 180
     or radius_km <= 0 then
    return;
  end if;
  return query
  select d.id, d.vehicle_id,
    st_distance(d.current_location::geography,
      st_setsrid(st_makepoint(user_lng, user_lat), 4326)::geography) / 1000,
    d.rating, d.total_trips, null::text, v.make, v.model, v.color, v.license_plate,
    st_y(d.current_location::geometry), st_x(d.current_location::geometry)
  from public.drivers d
  join public.vehicles v on v.id = d.vehicle_id
  where d.status = 'online'
    and d.is_available is true
    and v.is_verified is true
    and d.current_location is not null
    and d.last_location_update > now() - interval '5 minutes'
    and st_dwithin(d.current_location::geography,
      st_setsrid(st_makepoint(user_lng, user_lat), 4326)::geography, radius_km * 1000)
  order by 3
  limit 20;
end;
$function$;

create or replace function public.get_drivers_in_bounds(
  min_lat double precision, max_lat double precision,
  min_lng double precision, max_lng double precision
)
returns table (
  driver_id uuid, latitude double precision, longitude double precision,
  heading double precision, vehicle_type text, rating numeric
)
language plpgsql stable security invoker
set search_path to 'pg_catalog', 'public', 'extensions', 'pg_temp'
as $function$
begin
  if min_lat is null or max_lat is null or min_lng is null or max_lng is null
     or min_lat not between -90 and 90 or max_lat not between -90 and 90
     or min_lng not between -180 and 180 or max_lng not between -180 and 180
     or min_lat > max_lat or min_lng > max_lng then
    return;
  end if;
  return query
  select d.id, st_y(d.current_location::geometry), st_x(d.current_location::geometry),
    dl.heading, null::text, d.rating
  from public.drivers d
  left join public.driver_locations dl on dl.driver_id = d.id
  left join public.vehicles v on v.id = d.vehicle_id
  where d.status = 'online'
    and d.is_available is true
    and v.is_verified is true
    and d.current_location is not null
    and st_y(d.current_location::geometry) between min_lat and max_lat
    and st_x(d.current_location::geometry) between min_lng and max_lng
    and d.last_location_update > now() - interval '2 minutes';
end;
$function$;

revoke all on function public.find_nearby_drivers(double precision, double precision, double precision) from public, anon, authenticated;
grant execute on function public.find_nearby_drivers(double precision, double precision, double precision) to service_role;
revoke all on function public.get_drivers_in_bounds(double precision, double precision, double precision, double precision) from public, anon, authenticated;
grant execute on function public.get_drivers_in_bounds(double precision, double precision, double precision, double precision) to service_role;

commit;
