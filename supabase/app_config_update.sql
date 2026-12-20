create table if not exists public.app_config (
  app_key text primary key check (app_key in ('customer', 'rider', 'merchant')),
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
    '1.0.3',
    '1.0.3',
    true,
    'https://github.com/undercoverking360-svg/CRWO-RIDE/releases/download/v1.0-customer/CRWO-Customer.apk',
    'CRWO Super App User v1.0.3: Ride, Parcel, Food & Grocery ordering, Cart & Reorder, Privacy Mode & Force Update.'
  ),
  (
    'rider',
    '1.0.2',
    '1.0.2',
    true,
    'https://github.com/undercoverking360-svg/CRWO-RIDE/releases/download/v1.0-rider/CRWO-Rider.apk',
    'CRWO Rider v1.0.2: Ride, Parcel & Food/Grocery deliveries, Floating Cash (Rs 1000 limit), Extended Vehicles & Ratings.'
  ),
  (
    'merchant',
    '1.0.0',
    '1.0.0',
    true,
    'https://github.com/undercoverking360-svg/CRWO-RIDE/releases/download/v1.0-merchant/CRWO-Merchant.apk',
    'CRWO Merchant v1.0.0: Live Radar with Temple Bell, Catalog Management, Wallet Graph, Cash Confirmation & Force Update.'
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
