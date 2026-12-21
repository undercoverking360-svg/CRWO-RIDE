-- ============================================================================
-- CRWO Captain Digital ID Card & Address/Pincode Series Migration
-- Generates sequential IDs per 6-digit PIN Code: CRWO-<PINCODE>-001, 002, ...
-- ============================================================================

alter table public.profiles
  add column if not exists crwo_id text unique,
  add column if not exists address text,
  add column if not exists city text,
  add column if not exists state text,
  add column if not exists pincode text;

create index if not exists idx_profiles_crwo_id on public.profiles(crwo_id);
create index if not exists idx_profiles_role_city_state on public.profiles(role, state, city);

create or replace function public.assign_crwo_captain_id()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pin text;
  v_next int;
begin
  if NEW.role = 'rider' and (NEW.crwo_id is null or btrim(NEW.crwo_id) = '') then
    v_pin := regexp_replace(coalesce(NEW.pincode, ''), '[^0-9]', '', 'g');
    if length(v_pin) = 6 then
      perform pg_advisory_xact_lock(hashtext('crwo_id_' || v_pin));
      select coalesce(
        max(
          case
            when split_part(crwo_id, '-', 3) ~ '^[0-9]+$'
            then split_part(crwo_id, '-', 3)::int
            else 0
          end
        ),
        0
      ) + 1
      into v_next
      from public.profiles
      where crwo_id like ('CRWO-' || v_pin || '-%');

      NEW.pincode := v_pin;
      NEW.crwo_id := 'CRWO-' || v_pin || '-' || lpad(v_next::text, 3, '0');
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_assign_crwo_captain_id on public.profiles;
create trigger trg_assign_crwo_captain_id
  before insert or update of pincode, role, crwo_id on public.profiles
  for each row
  execute function public.assign_crwo_captain_id();
