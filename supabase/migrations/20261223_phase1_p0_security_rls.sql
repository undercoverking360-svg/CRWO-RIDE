-- ============================================================================
-- CRWO Phase 1 — P0 Security RLS Hardening
-- Fixes:
--   1. public.profiles  : removes USING (true) SELECT & UPDATE
--   2. public.rides     : removes USING (true) SELECT & UPDATE; hides customer
--                         phone/OTP/exact pickup street before accept via
--                         public.get_searching_rides_safe(p_vehicle_type)
--   3. public.rider_kyc : strictly owner rider + admin ONLY (Aadhaar/PAN/DL)
--   4. Missing tables   : creates public.site_settings & public.contact_messages
--                         with strict RLS (eliminates 404s from Admin/Ticker)
--   5. One-time helper  : public.get_rider_public_stats(uuid) for customer card
-- ============================================================================

-- 0. Safe non-recursive admin check helper
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- 1. public.profiles — strictly scoped SELECT & UPDATE
drop policy if exists "profiles_select_authenticated" on public.profiles;
drop policy if exists "profiles_select_scoped" on public.profiles;
create policy "profiles_select_scoped"
  on public.profiles for select
  to authenticated
  using (
    id = (select auth.uid())
    or public.is_admin()
    or exists (
      select 1
      from public.rides r
      where r.status in ('accepted', 'arrived', 'started', 'completed')
        and (
          (r.customer_id = (select auth.uid()) and r.rider_id = profiles.id)
          or (r.rider_id = (select auth.uid()) and r.customer_id = profiles.id)
        )
    )
    or exists (
      select 1
      from public.favorite_riders f
      where f.customer_id = (select auth.uid())
        and f.rider_id = profiles.id
    )
  );

drop policy if exists "profiles_update_mvp" on public.profiles;
drop policy if exists "profiles_update_own_or_admin" on public.profiles;
create policy "profiles_update_own_or_admin"
  on public.profiles for update
  to authenticated
  using (
    id = (select auth.uid())
    or public.is_admin()
  )
  with check (
    id = (select auth.uid())
    or public.is_admin()
  );

-- 2. public.rides — strictly scoped SELECT & UPDATE
drop policy if exists "rides_select_authenticated" on public.rides;
drop policy if exists "rides_select_scoped" on public.rides;
create policy "rides_select_scoped"
  on public.rides for select
  to authenticated
  using (
    customer_id = (select auth.uid())
    or rider_id = (select auth.uid())
    or public.is_admin()
  );

drop policy if exists "rides_update_authenticated" on public.rides;
drop policy if exists "rides_update_scoped" on public.rides;
create policy "rides_update_scoped"
  on public.rides for update
  to authenticated
  using (
    customer_id = (select auth.uid())
    or rider_id = (select auth.uid())
    or public.is_admin()
    or (
      status = 'searching'
      and rider_id is null
      and exists (
        select 1
        from public.profiles p
        where p.id = (select auth.uid())
          and p.role = 'rider'
          and p.is_verified = true
          and p.is_online = true
      )
    )
  )
  with check (
    customer_id = (select auth.uid())
    or rider_id = (select auth.uid())
    or public.is_admin()
  );

-- Safe pre-accept searching rides RPC:
-- Does NOT expose customer_id, customer phone, otp_code, drop_otp_code,
-- receiver_name, receiver_phone, or exact house/street address before accept!
create or replace function public.get_searching_rides_safe(p_vehicle_type text)
returns table (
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
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_ok boolean;
begin
  if v_uid is null then
    return;
  end if;

  select exists (
    select 1
    from public.profiles p
    where p.id = v_uid
      and (
        p.role = 'admin'
        or (p.role = 'rider' and p.is_verified = true and p.is_online = true)
      )
  ) into v_ok;

  if not v_ok then
    return;
  end if;

  return query
  select
    r.id,
    r.vehicle_type,
    r.service_type,
    r.distance_km,
    r.fare_amount,
    round(r.pickup_lat::numeric, 3)::double precision as pickup_lat,
    round(r.pickup_lng::numeric, 3)::double precision as pickup_lng,
    coalesce(nullif(btrim(split_part(r.pickup_address, ',', greatest(1, array_length(string_to_array(r.pickup_address, ','), 1) - 2))), ''), 'Pickup Area') as pickup_address,
    coalesce(nullif(btrim(split_part(r.drop_address, ',', greatest(1, array_length(string_to_array(r.drop_address, ','), 1) - 2))), ''), 'Drop Area') as drop_address,
    r.status,
    r.created_at
  from public.rides r
  where r.status = 'searching'
    and r.rider_id is null
    and r.vehicle_type = p_vehicle_type
  order by r.created_at desc
  limit 20;
end;
$$;

revoke all on function public.get_searching_rides_safe(text) from public, anon;
grant execute on function public.get_searching_rides_safe(text) to authenticated;

-- 3. public.rider_kyc — ONLY owner rider and admin can read/update
drop policy if exists "rider_kyc_select_authenticated" on public.rider_kyc;
drop policy if exists "rider_kyc_select_owner_or_admin" on public.rider_kyc;
create policy "rider_kyc_select_owner_or_admin"
  on public.rider_kyc for select
  to authenticated
  using (
    rider_id = (select auth.uid())
    or public.is_admin()
  );

drop policy if exists "rider_kyc_update_authenticated" on public.rider_kyc;
drop policy if exists "rider_kyc_update_owner_or_admin" on public.rider_kyc;
create policy "rider_kyc_update_owner_or_admin"
  on public.rider_kyc for update
  to authenticated
  using (
    rider_id = (select auth.uid())
    or public.is_admin()
  )
  with check (
    rider_id = (select auth.uid())
    or public.is_admin()
  );

-- 4. Missing tables referenced by Admin & AnnouncementBar UI
create table if not exists public.site_settings (
  id text primary key,
  ticker_message text,
  ticker_i18n jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.site_settings enable row level security;

drop policy if exists "site_settings_select_all" on public.site_settings;
create policy "site_settings_select_all"
  on public.site_settings for select
  to anon, authenticated
  using (true);

drop policy if exists "site_settings_write_authenticated" on public.site_settings;
drop policy if exists "site_settings_update_authenticated" on public.site_settings;
drop policy if exists "site_settings_delete_authenticated" on public.site_settings;
drop policy if exists "site_settings_insert_admin" on public.site_settings;
drop policy if exists "site_settings_update_admin" on public.site_settings;
drop policy if exists "site_settings_delete_admin" on public.site_settings;

create policy "site_settings_insert_admin"
  on public.site_settings for insert
  to authenticated
  with check (public.is_admin());

create policy "site_settings_update_admin"
  on public.site_settings for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "site_settings_delete_admin"
  on public.site_settings for delete
  to authenticated
  using (public.is_admin());

create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  topic text not null default 'General Support',
  message text not null,
  status text not null default 'new' check (status in ('new', 'resolved')),
  created_at timestamptz not null default now()
);

alter table public.contact_messages enable row level security;

drop policy if exists "contact_messages_insert_public" on public.contact_messages;
create policy "contact_messages_insert_public"
  on public.contact_messages for insert
  to anon, authenticated
  with check (true);

drop policy if exists "contact_messages_select_authenticated" on public.contact_messages;
drop policy if exists "contact_messages_update_authenticated" on public.contact_messages;
drop policy if exists "contact_messages_select_admin" on public.contact_messages;
drop policy if exists "contact_messages_update_admin" on public.contact_messages;

create policy "contact_messages_select_admin"
  on public.contact_messages for select
  to authenticated
  using (public.is_admin());

create policy "contact_messages_update_admin"
  on public.contact_messages for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 5. Safe rider aggregate stats helper (so customer sees total completed rides
--    without needing SELECT access to other customers' ride rows)
create or replace function public.get_rider_public_stats(p_rider_id uuid)
returns table (
  completed_count bigint,
  avg_rating numeric,
  rating_count bigint
)
language sql
stable
security definer
set search_path = public
as $$
  with rider_rides as (
    select id from public.rides
    where rider_id = p_rider_id and status = 'completed'
  ),
  ratings as (
    select nullif(split_part(m.message, ':', 2), '')::numeric as stars
    from public.ride_messages m
    join rider_rides rr on rr.id = m.ride_id
    where m.message like '__CRWO_RATING__:%'
  )
  select
    (select count(*) from rider_rides) as completed_count,
    coalesce((select round(avg(stars), 1) from ratings where stars between 1 and 5), 0) as avg_rating,
    (select count(*) from ratings where stars between 1 and 5) as rating_count;
$$;

revoke all on function public.get_rider_public_stats(uuid) from public, anon;
grant execute on function public.get_rider_public_stats(uuid) to authenticated;

-- ============================================================================
-- VERIFICATION TEST SQL (run as postgres in SQL Editor with 3 real UUIDs):
--   -- 1. Rider A tries to read Rider B's KYC (MUST return 0 rows):
--   set local role authenticated;
--   select set_config('request.jwt.claims', '{"sub":"<RIDER_A_UUID>","role":"authenticated"}', true);
--   select * from public.rider_kyc where rider_id = '<RIDER_B_UUID>';
--
--   -- 2. Customer tries to read another customer's ride (MUST return 0 rows):
--   select set_config('request.jwt.claims', '{"sub":"<CUSTOMER_UUID>","role":"authenticated"}', true);
--   select * from public.rides where customer_id <> '<CUSTOMER_UUID>';
--
--   -- 3. Admin reads all KYC & rides (MUST return all rows):
--   select set_config('request.jwt.claims', '{"sub":"<ADMIN_UUID>","role":"authenticated"}', true);
--   select count(*) from public.rider_kyc;
--   select count(*) from public.rides;
-- ============================================================================
