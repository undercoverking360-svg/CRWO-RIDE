-- ============================================================
-- CRWO Realtime ETA, Cancel Reason & Mid-Ride Fare Upgrade
-- Run once in Supabase SQL Editor
-- ============================================================

alter table public.rides
  add column if not exists cancel_reason text,
  add column if not exists cancelled_by text,
  add column if not exists actual_distance_km numeric(10,2),
  add column if not exists original_fare_amount numeric(10,2),
  add column if not exists eta_minutes integer,
  add column if not exists eta_distance_km numeric(10,2);

comment on column public.rides.cancel_reason is 'Reason selected/entered when customer or rider cancels the ride';
comment on column public.rides.cancelled_by is 'customer or rider';
comment on column public.rides.actual_distance_km is 'Actual km driven from pickup (updated on early ride end)';
comment on column public.rides.original_fare_amount is 'Original booked fare before any mid-ride early-end recalculation';
comment on column public.rides.eta_minutes is 'Realtime ETA in minutes to pickup (accepted/arrived) or drop (started)';
comment on column public.rides.eta_distance_km is 'Realtime remaining distance in km to pickup or drop';
