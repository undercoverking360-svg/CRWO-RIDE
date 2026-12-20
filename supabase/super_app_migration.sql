-- CRWO Super-App Expansion: Merchant/Vendor, Food/Grocery Commerce, Parcel & Floating Cash
-- Run this in Supabase SQL Editor.

-- 1. Extend profiles roles & vehicle_types
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('customer', 'rider', 'merchant', 'admin'));

alter table public.profiles drop constraint if exists profiles_vehicle_type_check;
alter table public.profiles
  add constraint profiles_vehicle_type_check
  check (vehicle_type is null or vehicle_type in ('bike', 'auto', 'cab', 'truck', 'van', 'hyva', 'container'));

-- 2. Merchants / Vendors table
create table if not exists public.merchants (
  id uuid primary key references public.profiles(id) on delete cascade,
  owner_name text not null,
  phone text not null,
  email text not null,
  country text not null default 'India',
  state text not null,
  district text not null,
  city_village text not null,
  pin_code text not null,
  shop_name text not null,
  service_type text not null check (service_type in ('food', 'grocery')),
  shop_lat double precision not null,
  shop_lng double precision not null,
  shop_image_url text,
  gstin text,
  fssai_fci_cert text,
  upi_id text not null,
  is_approved boolean not null default false,
  is_online boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.merchants enable row level security;
drop policy if exists "merchants_select_all" on public.merchants;
create policy "merchants_select_all" on public.merchants for select to anon, authenticated using (true);
drop policy if exists "merchants_insert_auth" on public.merchants;
create policy "merchants_insert_auth" on public.merchants for insert to authenticated with check (auth.uid() = id);
drop policy if exists "merchants_update_auth" on public.merchants;
create policy "merchants_update_auth" on public.merchants for update to authenticated using (true) with check (true);

-- 3. Merchant Catalog Items (Food / Grocery)
create table if not exists public.merchant_items (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  service_type text not null check (service_type in ('food', 'grocery')),
  name text not null,
  image_url text,
  price numeric not null check (price >= 0),
  unit text not null default '1 pc',
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.merchant_items enable row level security;
drop policy if exists "merchant_items_select_all" on public.merchant_items;
create policy "merchant_items_select_all" on public.merchant_items for select to anon, authenticated using (true);
drop policy if exists "merchant_items_write_auth" on public.merchant_items;
create policy "merchant_items_write_auth" on public.merchant_items for all to authenticated using (true) with check (true);

-- 4. Commerce Orders (Food & Grocery)
create table if not exists public.commerce_orders (
  id uuid primary key default gen_random_uuid(),
  order_type text not null check (order_type in ('food', 'grocery')),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  rider_id uuid references public.profiles(id) on delete set null,
  items_json jsonb not null default '[]'::jsonb,
  items_total numeric not null default 0,
  delivery_fee numeric not null default 25,
  total_amount numeric not null default 0,
  pickup_address text not null default '',
  pickup_lat double precision,
  pickup_lng double precision,
  drop_address text not null default '',
  drop_lat double precision,
  drop_lng double precision,
  pickup_otp text not null,
  drop_otp text not null,
  status text not null default 'placed' check (
    status in ('placed', 'merchant_accepted', 'ready_for_pickup', 'rider_assigned', 'picked_up', 'delivered', 'completed', 'cancelled')
  ),
  payment_mode text not null default 'pending',
  cash_collected_by_rider numeric not null default 0,
  rider_settlement_status text not null default 'none' check (
    rider_settlement_status in ('none', 'floating', 'pending_confirm', 'settled')
  ),
  delivery_fee_paid boolean not null default false,
  customer_rating int,
  merchant_rating int,
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);

alter table public.commerce_orders enable row level security;
drop policy if exists "commerce_orders_auth_all" on public.commerce_orders;
create policy "commerce_orders_auth_all" on public.commerce_orders for all to authenticated using (true) with check (true);

-- 5. Parcel Orders
create table if not exists public.parcel_orders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  rider_id uuid references public.profiles(id) on delete set null,
  vehicle_type text not null check (vehicle_type in ('bike', 'auto', 'truck', 'van', 'hyva', 'container')),
  pickup_address text not null,
  pickup_lat double precision not null,
  pickup_lng double precision not null,
  pickup_phone text not null,
  drop_address text not null,
  drop_lat double precision not null,
  drop_lng double precision not null,
  drop_phone text not null,
  goods_description text not null,
  weight_kg numeric not null default 1,
  distance_km numeric not null default 1,
  fare_amount numeric not null default 30,
  pickup_otp text not null,
  drop_otp text not null,
  status text not null default 'searching' check (
    status in ('searching', 'accepted', 'arrived_pickup', 'picked_up', 'delivered', 'cancelled')
  ),
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);

alter table public.parcel_orders enable row level security;
drop policy if exists "parcel_orders_auth_all" on public.parcel_orders;
create policy "parcel_orders_auth_all" on public.parcel_orders for all to authenticated using (true) with check (true);

-- 6. Enable Realtime
do $$
begin
  alter publication supabase_realtime add table public.merchants;
exception when duplicate_object then null; when undefined_object then null; end $$;
do $$
begin
  alter publication supabase_realtime add table public.merchant_items;
exception when duplicate_object then null; when undefined_object then null; end $$;
do $$
begin
  alter publication supabase_realtime add table public.commerce_orders;
exception when duplicate_object then null; when undefined_object then null; end $$;
do $$
begin
  alter publication supabase_realtime add table public.parcel_orders;
exception when duplicate_object then null; when undefined_object then null; end $$;
