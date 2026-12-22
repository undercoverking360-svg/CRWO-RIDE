-- Phase 4: Firebase Cloud Messaging (FCM) background ride ringing support
-- Run on Supabase project: CRWO RIDE (fkwncejhcahnqfmvbban)
-- Safe to re-run (idempotent).

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS fcm_token text,
  ADD COLUMN IF NOT EXISTS fcm_token_updated_at timestamp with time zone;

-- Server-only RPC for the dispatch Edge Function (never exposes tokens to clients).
CREATE OR REPLACE FUNCTION public.get_nearby_rider_fcm_tokens(
  p_lat double precision,
  p_lng double precision,
  p_vehicle text,
  p_service_type text DEFAULT 'ride',
  p_radius_km double precision DEFAULT 5.0
)
RETURNS TABLE(
  rider_id uuid,
  fcm_token text,
  distance_km double precision
)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  with candidates as (
    select
      p.id as rider_id,
      p.fcm_token,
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
      and p.fcm_token is not null
      and length(btrim(p.fcm_token)) > 10
      and p.current_lat is not null
      and p.current_lng is not null
      and p.last_location_at >= now() - interval '3 minutes'
      and (
        (coalesce(lower(p_service_type), 'ride') = 'parcel' and coalesce(p.mode_parcel, true) = true)
        or (coalesce(lower(p_service_type), 'ride') = 'food' and coalesce(p.mode_food, true) = true)
        or (coalesce(lower(p_service_type), 'ride') = 'grocery' and coalesce(p.mode_grocery, true) = true)
        or (coalesce(lower(p_service_type), 'ride') = 'ride' and coalesce(p.mode_ride, true) = true)
      )
      and not exists (
        select 1
        from public.rides r
        where r.rider_id = p.id
          and r.status in ('accepted', 'arrived', 'started')
      )
  )
  select
    c.rider_id,
    c.fcm_token,
    round(c.distance_km::numeric, 2)::double precision as distance_km
  from candidates c
  where c.distance_km <= p_radius_km
  order by c.distance_km asc
  limit 100;
$function$;

REVOKE ALL ON FUNCTION public.get_nearby_rider_fcm_tokens(double precision, double precision, text, text, double precision) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_nearby_rider_fcm_tokens(double precision, double precision, text, text, double precision) TO service_role;
