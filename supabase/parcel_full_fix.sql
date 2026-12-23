-- ============================================================
-- CRWO Parcel Full Fix Migration
-- 1. Allow 'started' & 'reached_drop' statuses in parcel_orders
-- 2. Allow 'cab' in parcel_orders vehicle_type check
-- 3. Create public.parcel_messages for In-App Privacy Chat on parcels
-- 4. Enable Realtime on public.parcel_orders & public.parcel_messages
-- ============================================================

alter table public.parcel_orders drop constraint if exists parcel_orders_status_check;
alter table public.parcel_orders add constraint parcel_orders_status_check
  check (status = any (array['searching','accepted','arrived_pickup','picked_up','started','reached_drop','delivered','cancelled']));

alter table public.parcel_orders drop constraint if exists parcel_orders_vehicle_type_check;
alter table public.parcel_orders add constraint parcel_orders_vehicle_type_check
  check (vehicle_type = any (array['bike','auto','cab','van','truck','hyva','container']));

alter table public.parcel_orders
  add column if not exists drop_otp_verified boolean not null default false;

create table if not exists public.parcel_messages (
  id uuid primary key default gen_random_uuid(),
  parcel_id uuid not null references public.parcel_orders(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  message text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_parcel_messages_parcel on public.parcel_messages(parcel_id);
alter table public.parcel_messages enable row level security;

drop policy if exists "parcel_messages_auth_all" on public.parcel_messages;
create policy "parcel_messages_auth_all" on public.parcel_messages
  for all using (auth.uid() is not null) with check (auth.uid() is not null);

do $$
begin
  alter publication supabase_realtime add table public.parcel_orders;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.parcel_messages;
exception when duplicate_object then null;
end $$;
