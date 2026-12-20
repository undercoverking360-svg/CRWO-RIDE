-- =====================================================================
-- CRWO — Commission-free Ride With Owners
-- Complete MVP Database Schema (Supabase / PostgreSQL)
-- Run this entire file inside Supabase Dashboard -> SQL Editor -> New Query
-- =====================================================================

create extension if not exists pgcrypto;

-- 1. PROFILES TABLE (Customers, Owners/Riders, Admins)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'customer' check (role in ('customer', 'rider', 'admin')),
  full_name text not null default '',
  phone text not null default '',
  vehicle_type text check (vehicle_type is null or vehicle_type in ('bike', 'auto', 'cab')),
  vehicle_number text,
  upi_id text,
  is_verified boolean not null default false,
  is_online boolean not null default false,
  current_lat double precision,
  current_lng double precision,
  last_location_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_profiles_role_online
  on public.profiles (role, vehicle_type, is_online, is_verified);

-- 2. RATE CARDS TABLE (Live Editable Fares — 0% Commission)
create table if not exists public.rate_cards (
  vehicle_type text primary key check (vehicle_type in ('bike', 'auto', 'cab')),
  base_fare numeric(10, 2) not null check (base_fare >= 0),
  per_km_rate numeric(10, 2) not null check (per_km_rate >= 0),
  min_fare numeric(10, 2) not null check (min_fare >= 0),
  updated_at timestamptz not null default now()
);

-- Seed default rates: Bike (15, 6, 20), Auto (25, 10, 30), Cab (45, 14, 60)
insert into public.rate_cards (vehicle_type, base_fare, per_km_rate, min_fare)
values
  ('bike', 15, 6, 20),
  ('auto', 25, 10, 30),
  ('cab', 45, 14, 60)
on conflict (vehicle_type) do nothing;

-- 3. RIDES TABLE
create table if not exists public.rides (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  rider_id uuid references public.profiles(id) on delete set null,
  vehicle_type text not null check (vehicle_type in ('bike', 'auto', 'cab')),
  pickup_address text not null,
  pickup_lat double precision not null,
  pickup_lng double precision not null,
  drop_address text not null,
  drop_lat double precision not null,
  drop_lng double precision not null,
  distance_km numeric(10, 2) not null check (distance_km >= 0),
  fare_amount numeric(10, 2) not null check (fare_amount >= 0),
  company_commission numeric(10, 2) not null default 0,
  otp_code text not null,
  status text not null default 'searching'
    check (status in ('searching', 'accepted', 'arrived', 'started', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz
);

create index if not exists idx_rides_status_vehicle
  on public.rides (status, vehicle_type, created_at desc);

create index if not exists idx_rides_customer
  on public.rides (customer_id, created_at desc);

create index if not exists idx_rides_rider
  on public.rides (rider_id, created_at desc);

-- 4. RIDE MESSAGES TABLE (Free In-App Privacy Chat)
create table if not exists public.ride_messages (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  message text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_ride_messages_ride
  on public.ride_messages (ride_id, created_at asc);

-- 5. FAVORITE RIDERS TABLE ("Apna Favorite Owner")
create table if not exists public.favorite_riders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  rider_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (customer_id, rider_id)
);

create index if not exists idx_favorite_riders_customer
  on public.favorite_riders (customer_id);

-- 5B. RIDER KYC TABLE (Compulsory + 12-Month Optional Docs)
create table if not exists public.rider_kyc (
  rider_id uuid primary key references public.profiles(id) on delete cascade,
  full_name text not null,
  father_name text not null,
  dob date not null,
  aadhaar_number text not null,
  aadhaar_doc_path text not null,
  pan_number text not null,
  pan_doc_path text not null,
  rc_number text not null,
  rc_doc_path text not null,
  dl_number text,
  dl_doc_path text,
  insurance_number text,
  insurance_doc_path text,
  puc_number text,
  puc_doc_path text,
  optional_docs_due_at timestamptz not null default (now() + interval '12 months'),
  kyc_status text not null default 'pending' check (kyc_status in ('pending', 'approved', 'rejected')),
  rejection_reason text,
  reviewed_at timestamptz,
  submitted_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index if not exists idx_rider_kyc_status
  on public.rider_kyc (kyc_status, submitted_at desc);

-- 6. FIND NEARBY RIDERS (Safe Clamped Haversine Formula)
create or replace function public.find_nearby_riders(
  p_lat double precision,
  p_lng double precision,
  p_vehicle text,
  p_radius_km double precision default 5.0
)
returns table (
  id uuid,
  full_name text,
  phone text,
  vehicle_type text,
  vehicle_number text,
  upi_id text,
  current_lat double precision,
  current_lng double precision,
  last_location_at timestamptz,
  distance_km double precision
)
language sql
stable
security definer
set search_path = public
as $$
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
$$;

-- 7. ENABLE SUPABASE REALTIME (Idempotent)
do $$
begin
  alter publication supabase_realtime add table public.rides;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.ride_messages;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.profiles;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.rider_kyc;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

-- 8. ROW LEVEL SECURITY (Working MVP Policies)
-- NOTE: Before public production launch, restrict admin UPDATE policies
-- on rate_cards and profiles (is_verified) to users with role = 'admin'
-- using a SECURITY DEFINER helper function to avoid RLS recursion.

alter table public.rate_cards enable row level security;
alter table public.profiles enable row level security;
alter table public.rides enable row level security;
alter table public.ride_messages enable row level security;
alter table public.favorite_riders enable row level security;

-- rate_cards policies
drop policy if exists "rate_cards_select_all" on public.rate_cards;
create policy "rate_cards_select_all"
  on public.rate_cards for select
  to anon, authenticated
  using (true);

drop policy if exists "rate_cards_write_authenticated" on public.rate_cards;
create policy "rate_cards_write_authenticated"
  on public.rate_cards for insert
  to authenticated
  with check (true);

drop policy if exists "rate_cards_update_authenticated" on public.rate_cards;
create policy "rate_cards_update_authenticated"
  on public.rate_cards for update
  to authenticated
  using (true)
  with check (true);

-- profiles policies
drop policy if exists "profiles_select_authenticated" on public.profiles;
create policy "profiles_select_authenticated"
  on public.profiles for select
  to authenticated
  using (true);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "profiles_update_mvp" on public.profiles;
create policy "profiles_update_mvp"
  on public.profiles for update
  to authenticated
  using (true)
  with check (true);

-- rides policies
drop policy if exists "rides_select_authenticated" on public.rides;
create policy "rides_select_authenticated"
  on public.rides for select
  to authenticated
  using (true);

drop policy if exists "rides_insert_customer" on public.rides;
create policy "rides_insert_customer"
  on public.rides for insert
  to authenticated
  with check (auth.uid() = customer_id);

drop policy if exists "rides_update_authenticated" on public.rides;
create policy "rides_update_authenticated"
  on public.rides for update
  to authenticated
  using (true)
  with check (true);

-- ride_messages policies
drop policy if exists "ride_messages_select_participants" on public.ride_messages;
create policy "ride_messages_select_participants"
  on public.ride_messages for select
  to authenticated
  using (
    exists (
      select 1
      from public.rides r
      where r.id = ride_messages.ride_id
        and (r.customer_id = auth.uid() or r.rider_id = auth.uid())
    )
  );

drop policy if exists "ride_messages_insert_participants" on public.ride_messages;
create policy "ride_messages_insert_participants"
  on public.ride_messages for insert
  to authenticated
  with check (
    sender_id = auth.uid()
    and exists (
      select 1
      from public.rides r
      where r.id = ride_messages.ride_id
        and (r.customer_id = auth.uid() or r.rider_id = auth.uid())
    )
  );

-- favorite_riders policies
drop policy if exists "favorite_riders_select_own" on public.favorite_riders;
create policy "favorite_riders_select_own"
  on public.favorite_riders for select
  to authenticated
  using (auth.uid() = customer_id);

drop policy if exists "favorite_riders_insert_own" on public.favorite_riders;
create policy "favorite_riders_insert_own"
  on public.favorite_riders for insert
  to authenticated
  with check (auth.uid() = customer_id);

drop policy if exists "favorite_riders_delete_own" on public.favorite_riders;
create policy "favorite_riders_delete_own"
  on public.favorite_riders for delete
  to authenticated
  using (auth.uid() = customer_id);

-- rider_kyc RLS (MVP policies: authenticated select/insert/update)
-- NOTE: Before public production launch, restrict select/update of other
-- riders' KYC rows strictly to users with role = 'admin'.
alter table public.rider_kyc enable row level security;

drop policy if exists "rider_kyc_select_authenticated" on public.rider_kyc;
create policy "rider_kyc_select_authenticated"
  on public.rider_kyc for select
  to authenticated
  using (true);

drop policy if exists "rider_kyc_insert_authenticated" on public.rider_kyc;
create policy "rider_kyc_insert_authenticated"
  on public.rider_kyc for insert
  to authenticated
  with check (auth.uid() = rider_id);

drop policy if exists "rider_kyc_update_authenticated" on public.rider_kyc;
create policy "rider_kyc_update_authenticated"
  on public.rider_kyc for update
  to authenticated
  using (true)
  with check (true);

-- 9. PRIVATE SUPABASE STORAGE BUCKET ('kyc-docs') & POLICIES
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'kyc-docs',
  'kyc-docs',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Authenticated riders can upload/update only inside their own folder: <auth.uid()>/*
drop policy if exists "kyc_docs_insert_own_folder" on storage.objects;
create policy "kyc_docs_insert_own_folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'kyc-docs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "kyc_docs_update_own_folder" on storage.objects;
create policy "kyc_docs_update_own_folder"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'kyc-docs'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'kyc-docs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Authenticated admin/users can read via short-lived signed URLs (MVP policy).
-- NOTE: Before production launch, restrict cross-user reads to role = 'admin'.
drop policy if exists "kyc_docs_select_authenticated" on storage.objects;
create policy "kyc_docs_select_authenticated"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'kyc-docs');

drop policy if exists "kyc_docs_delete_own_folder" on storage.objects;
create policy "kyc_docs_delete_own_folder"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'kyc-docs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- 10. CONTACT MESSAGES TABLE (Public Contact Us -> Admin Inbox & Gmail)
create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  topic text not null default 'General Support',
  message text not null,
  status text not null default 'new' check (status in ('new', 'resolved')),
  created_at timestamptz not null default now()
);

create index if not exists idx_contact_messages_created
  on public.contact_messages (created_at desc);

do $$
begin
  alter publication supabase_realtime add table public.contact_messages;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

alter table public.contact_messages enable row level security;

drop policy if exists "contact_messages_insert_public" on public.contact_messages;
create policy "contact_messages_insert_public"
  on public.contact_messages for insert
  to anon, authenticated
  with check (true);

drop policy if exists "contact_messages_select_authenticated" on public.contact_messages;
create policy "contact_messages_select_authenticated"
  on public.contact_messages for select
  to authenticated
  using (true);

drop policy if exists "contact_messages_update_authenticated" on public.contact_messages;
create policy "contact_messages_update_authenticated"
  on public.contact_messages for update
  to authenticated
  using (true)
  with check (true);

-- 11. SITE SETTINGS TABLE (Live Moving Announcement Bar / Ticker)
create table if not exists public.site_settings (
  id text primary key,
  ticker_message text,
  ticker_i18n jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

do $$
begin
  alter publication supabase_realtime add table public.site_settings;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

alter table public.site_settings enable row level security;

drop policy if exists "site_settings_select_all" on public.site_settings;
create policy "site_settings_select_all"
  on public.site_settings for select
  to anon, authenticated
  using (true);

drop policy if exists "site_settings_write_authenticated" on public.site_settings;
create policy "site_settings_write_authenticated"
  on public.site_settings for insert
  to authenticated
  with check (true);

drop policy if exists "site_settings_update_authenticated" on public.site_settings;
create policy "site_settings_update_authenticated"
  on public.site_settings for update
  to authenticated
  using (true)
  with check (true);

drop policy if exists "site_settings_delete_authenticated" on public.site_settings;
create policy "site_settings_delete_authenticated"
  on public.site_settings for delete
  to authenticated
  using (true);

-- Also allow anon read on profiles/rides? No — Admin/Ride/Captain require auth in MVP,
-- while rate_cards remain readable publicly for price previews.


-- 11. SUPPORT MESSAGES & ADMIN GMAIL REPLY INBOX
create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  ride_id uuid references public.rides(id) on delete set null,
  sender_role text not null default 'guest',
  name text not null,
  email text not null,
  topic text not null default 'General Support',
  message text not null,
  admin_reply text,
  status text not null default 'open' check (status in ('open', 'replied', 'closed')),
  replied_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.support_messages add column if not exists ride_id uuid references public.rides(id) on delete set null;

alter table public.support_messages enable row level security;

drop policy if exists "support_messages_insert_all" on public.support_messages;
create policy "support_messages_insert_all"
  on public.support_messages for insert
  to anon, authenticated
  with check (true);

drop policy if exists "support_messages_select_authenticated" on public.support_messages;
create policy "support_messages_select_authenticated"
  on public.support_messages for select
  to authenticated
  using (true);

drop policy if exists "support_messages_update_authenticated" on public.support_messages;
create policy "support_messages_update_authenticated"
  on public.support_messages for update
  to authenticated
  using (true)
  with check (true);

do $$
begin
  alter publication supabase_realtime add table public.support_messages;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;


-- =====================================================================
-- 9. APP VERSION CONTROL (SERVER-SIDE FORCE UPDATE)
-- =====================================================================
create table if not exists public.app_config (
  app_key text primary key check (app_key in ('customer', 'rider')),
  latest_version text not null,
  min_supported_version text not null,
  force_update boolean not null default true,
  apk_url text not null,
  notes text,
  updated_at timestamptz not null default now()
);

alter table public.app_config enable row level security;

drop policy if exists "app_config_select_all" on public.app_config;
create policy "app_config_select_all"
  on public.app_config for select
  to anon, authenticated
  using (true);

drop policy if exists "app_config_write_authenticated" on public.app_config;
create policy "app_config_write_authenticated"
  on public.app_config for all
  to authenticated
  using (true)
  with check (true);

insert into public.app_config (app_key, latest_version, min_supported_version, force_update, apk_url, notes)
values
  (
    'customer',
    '1.0.2',
    '1.0.2',
    true,
    'https://github.com/undercoverking360-svg/CRWO-RIDE/releases/download/v1.0-customer/CRWO-Customer.apk',
    'Latest CRWO User build with Force Update protection, Privacy Mode, 5-Star Ratings & Ola Maps.'
  ),
  (
    'rider',
    '1.0.1',
    '1.0.1',
    true,
    'https://github.com/undercoverking360-svg/CRWO-RIDE/releases/download/v1.0-rider/CRWO-Rider.apk',
    'Latest CRWO Rider build with Force Update protection, Wallet Graph, Pending Docs & 5-Star Ratings.'
  )
on conflict (app_key) do update set
  latest_version = excluded.latest_version,
  min_supported_version = excluded.min_supported_version,
  force_update = excluded.force_update,
  apk_url = excluded.apk_url,
  notes = excluded.notes,
  updated_at = now();

create or replace function public.is_app_version_allowed(p_app_key text, p_version text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_min text;
  v_cur_parts int[];
  v_min_parts int[];
begin
  select min_supported_version into v_min
  from public.app_config
  where app_key = p_app_key;

  if v_min is null then
    return true;
  end if;

  v_cur_parts := string_to_array(regexp_replace(coalesce(p_version, '0.0.0'), '[^0-9.]', '', 'g'), '.')::int[];
  v_min_parts := string_to_array(regexp_replace(v_min, '[^0-9.]', '', 'g'), '.')::int[];

  for i in 1..3 loop
    if coalesce(v_cur_parts[i], 0) < coalesce(v_min_parts[i], 0) then
      return false;
    elsif coalesce(v_cur_parts[i], 0) > coalesce(v_min_parts[i], 0) then
      return true;
    end if;
  end loop;

  return true;
end;
$$;
