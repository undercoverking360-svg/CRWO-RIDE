-- ============================================================================
-- CRWO FinTech Upgrade: Razorpay Subscription (₹99/mo), 2% Maintenance Wallet,
-- Donate ("Support Us"), Tamper-Proof Payment History & Admin Access Control
-- ============================================================================

-- 1. Extend public.profiles with billing & plan columns
alter table public.profiles
  add column if not exists billing_enabled boolean not null default false,
  add column if not exists plan_type text not null default 'commission_2pct',
  add column if not exists subscription_expires_at timestamptz,
  add column if not exists maintenance_due_balance numeric(10,2) not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_plan_type_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_plan_type_check
      check (plan_type in ('subscription_99', 'commission_2pct'));
  end if;
end $$;

-- 2. Server-trusted Razorpay Order Intent table
create table if not exists public.razorpay_orders (
  id text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  purpose text not null check (purpose in ('donation', 'subscription_99', 'commission_clearance')),
  amount_inr numeric(10,2) not null check (amount_inr > 0),
  status text not null default 'created' check (status in ('created', 'paid', 'failed')),
  created_at timestamptz not null default now()
);

create index if not exists idx_razorpay_orders_user_id on public.razorpay_orders(user_id);

-- 3. Tamper-proof Verified Payment History (written ONLY by server Service Role)
create table if not exists public.payment_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  purpose text not null check (purpose in ('donation', 'subscription_99', 'commission_clearance')),
  display_label text not null,
  amount_inr numeric(10,2) not null check (amount_inr > 0),
  razorpay_order_id text not null unique,
  razorpay_payment_id text not null unique,
  razorpay_signature text not null,
  verified_crypto boolean not null default true,
  paid_at timestamptz not null default now()
);

create index if not exists idx_payment_history_user_paid on public.payment_history(user_id, paid_at desc);

-- 4. Tamper-proof PostgreSQL Trigger for 2% Maintenance Commission Accrual
create or replace function public.accrue_two_percent_maintenance()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rider_id uuid;
  v_fare numeric(10,2) := 0;
  v_fee numeric(10,2) := 0;
  v_old_done boolean := false;
  v_new_done boolean := false;
begin
  if TG_TABLE_NAME = 'rides' then
    v_old_done := coalesce(OLD.status, '') in ('completed', 'delivered');
    v_new_done := coalesce(NEW.status, '') in ('completed', 'delivered');
    v_rider_id := NEW.rider_id;
    v_fare := coalesce(NEW.fare_amount, 0);
  elsif TG_TABLE_NAME = 'parcel_orders' then
    v_old_done := coalesce(OLD.status, '') in ('completed', 'delivered');
    v_new_done := coalesce(NEW.status, '') in ('completed', 'delivered');
    v_rider_id := NEW.rider_id;
    v_fare := coalesce(NEW.fare_amount, 0);
  elsif TG_TABLE_NAME = 'marketplace_orders' then
    v_old_done := coalesce(OLD.status, '') = 'completed';
    v_new_done := coalesce(NEW.status, '') = 'completed';
    v_rider_id := NEW.rider_id;
    v_fare := coalesce(NEW.delivery_fee, 0);
  end if;

  if v_new_done and not v_old_done and v_rider_id is not null and v_fare > 0 then
    v_fee := round(v_fare * 0.02, 2);
    if v_fee > 0 then
      update public.profiles
      set
        maintenance_due_balance = round(coalesce(maintenance_due_balance, 0) + v_fee, 2),
        is_online = case
          when round(coalesce(maintenance_due_balance, 0) + v_fee, 2) > 99 then false
          else is_online
        end
      where id = v_rider_id
        and billing_enabled = true
        and plan_type = 'commission_2pct';
    end if;
  end if;

  return NEW;
end;
$$;

drop trigger if exists trg_accrue_2pct_rides on public.rides;
create trigger trg_accrue_2pct_rides
  after update of status on public.rides
  for each row
  execute function public.accrue_two_percent_maintenance();

do $$
begin
  drop trigger if exists trg_accrue_2pct_parcel_orders on public.parcel_orders;
  create trigger trg_accrue_2pct_parcel_orders
    after update of status on public.parcel_orders
    for each row
    execute function public.accrue_two_percent_maintenance();
exception when undefined_table then null;
end $$;

do $$
begin
  drop trigger if exists trg_accrue_2pct_marketplace_orders on public.marketplace_orders;
  create trigger trg_accrue_2pct_marketplace_orders
    after update of status on public.marketplace_orders
    for each row
    execute function public.accrue_two_percent_maintenance();
exception when undefined_table then null;
end $$;

-- 5. Row Level Security (Browser cannot insert/update payment_history or razorpay_orders)
alter table public.razorpay_orders enable row level security;
alter table public.payment_history enable row level security;

drop policy if exists "razorpay_orders_select_own" on public.razorpay_orders;
create policy "razorpay_orders_select_own"
  on public.razorpay_orders for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "payment_history_select_own" on public.payment_history;
create policy "payment_history_select_own"
  on public.payment_history for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "payment_history_select_admin" on public.payment_history;
create policy "payment_history_select_admin"
  on public.payment_history for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  );

-- 6. Enable Realtime on payment_history and profiles
do $$
begin
  alter publication supabase_realtime add table public.payment_history;
exception when duplicate_object then null; when undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.profiles;
exception when duplicate_object then null; when undefined_object then null;
end $$;
