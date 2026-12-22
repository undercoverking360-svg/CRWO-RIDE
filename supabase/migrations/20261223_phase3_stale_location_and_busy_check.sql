-- Phase 3: Stale location rule (3 minutes) + server-side busy rider dispatch exclusion
-- Run on Supabase project: CRWO RIDE (fkwncejhcahnqfmvbban)
-- Safe to re-run (idempotent CREATE OR REPLACE).

CREATE OR REPLACE FUNCTION public.find_nearby_riders(
  p_lat double precision,
  p_lng double precision,
  p_vehicle text,
  p_radius_km double precision DEFAULT 5.0
)
RETURNS TABLE(
  id uuid,
  full_name text,
  phone text,
  vehicle_type text,
  vehicle_number text,
  upi_id text,
  current_lat double precision,
  current_lng double precision,
  last_location_at timestamp with time zone,
  distance_km double precision
)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  with candidates as (
    select
      p.id,
      p.full_name,
      p.phone,
      p.vehicle_type,
      p.vehicle_number,
      p.upi_id,
      p.current_lat,
      p.current_lng,
      p.last_location_at,
      6371.0 * acos(
        least(
          1.0,
          greatest(
            -1.0,
            cos(radians(p_lat))
              * cos(radians(p.current_lat))
              * cos(radians(p.current_lng) - radians(p_lng))
              + sin(radians(p_lat))
              * sin(radians(p.current_lat))
          )
        )
      ) as distance_km
    from public.profiles p
    where p.role = 'rider'
      and p.is_verified = true
      and p.is_online = true
      and p.vehicle_type = p_vehicle
      and p.current_lat is not null
      and p.current_lng is not null
      -- Phase 3: ignore stale location older than 3 minutes
      and p.last_location_at >= now() - interval '3 minutes'
      -- Phase 3: exclude busy riders already on an active ride
      and not exists (
        select 1
        from public.rides r
        where r.rider_id = p.id
          and r.status in ('accepted', 'arrived', 'started')
      )
  )
  select
    c.id,
    c.full_name,
    c.phone,
    c.vehicle_type,
    c.vehicle_number,
    c.upi_id,
    c.current_lat,
    c.current_lng,
    c.last_location_at,
    round(c.distance_km::numeric, 2)::double precision as distance_km
  from candidates c
  where c.distance_km <= p_radius_km
  order by c.distance_km asc;
$function$;

-- Also enforce stale-location & busy-rider guard on get_searching_rides_safe(p_vehicle_type)
CREATE OR REPLACE FUNCTION public.get_searching_rides_safe(p_vehicle_type text)
RETURNS TABLE(
  id uuid,
  vehicle_type text,
  service_type text,
  distance_km numeric,
  fare_amount numeric,
  pickup_lat double precision,
  pickup_lng double precision,
  pickup_address text,
  drop_address text,
  status text,
  created_at timestamp with time zone
)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  select
    r.id,
    r.vehicle_type,
    r.service_type,
    r.distance_km,
    r.fare_amount,
    round(r.pickup_lat::numeric, 3)::double precision as pickup_lat,
    round(r.pickup_lng::numeric, 3)::double precision as pickup_lng,
    r.pickup_address,
    r.drop_address,
    r.status,
    r.created_at
  from public.rides r
  where r.status = 'searching'
    and r.vehicle_type = p_vehicle_type
    -- Caller must be an online rider with fresh GPS (<= 3 min) and not busy on another ride
    and exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.role = 'rider'
        and p.is_online = true
        and p.last_location_at >= now() - interval '3 minutes'
        and not exists (
          select 1
          from public.rides ar
          where ar.rider_id = p.id
            and ar.status in ('accepted', 'arrived', 'started')
        )
    )
  order by r.created_at desc
  limit 15;
$function$;
