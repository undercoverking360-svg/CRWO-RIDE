create table if not exists public.app_config (
  app_key text primary key check (app_key in ('customer', 'rider')),
  latest_version text not null,
  min_supported_version text not null,
  force_update boolean not null default true,
  apk_url text not null,
  apk_size_bytes bigint,
  apk_size_mb numeric(6,2),
  bundle_url text,
  bundle_size_bytes bigint,
  bundle_size_mb numeric(6,2),
  bundle_checksum text,
  update_type text not null default 'ota' check (update_type in ('ota', 'apk')),
  commit_sha text,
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
drop policy if exists "app_config_write_admin" on public.app_config;
create policy "app_config_write_admin"
  on public.app_config for all
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  );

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
