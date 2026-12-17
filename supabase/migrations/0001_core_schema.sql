-- Loopback core schema. Already applied to the hosted project; kept here so the repo is reproducible.
create extension if not exists pgcrypto with schema extensions;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  role text not null default 'user' check (role in ('user','recycler','admin')),
  created_at timestamptz not null default now()
);

create table public.recyclers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  city text,
  state text,
  lat double precision not null,
  lng double precision not null,
  accepted_categories text[] not null default '{}',
  authorization_ref text,
  source_url text,
  contact_phone text,
  contact_email text,
  verified boolean not null default false,
  owner_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index recyclers_city_idx on public.recyclers (city);

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  image_path text,
  ai_output jsonb,
  user_corrections jsonb,
  device_type text,
  brand text,
  model_guess text,
  condition text,
  hazards text[] not null default '{}',
  decision text check (decision in ('repair','resell','recycle')),
  decision_score numeric,
  decision_explanation jsonb,
  est_weight_kg numeric,
  est_value_inr numeric,
  status text not null default 'identified' check (status in ('identified','decided','handed_over')),
  created_at timestamptz not null default now()
);
create index devices_user_idx on public.devices (user_id, created_at desc);

create table public.handovers (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  device_id uuid not null references public.devices(id) on delete cascade,
  recycler_id uuid not null references public.recyclers(id),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','received','cancelled')),
  receipt_code text not null unique,
  receipt_hash text not null,
  prev_hash text not null,
  created_at timestamptz not null,
  received_at timestamptz
);
create index handovers_user_idx on public.handovers (user_id);
create index handovers_recycler_idx on public.handovers (recycler_id);
create unique index handovers_one_active_per_device on public.handovers (device_id) where status <> 'cancelled';

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin'); $$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'name', split_part(coalesce(new.email,'user'), '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.recyclers enable row level security;
alter table public.devices enable row level security;
alter table public.handovers enable row level security;

create policy "profiles_select_own" on public.profiles for select to authenticated using (id = auth.uid());
create policy "profiles_update_own" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
revoke update on public.profiles from authenticated, anon;
grant update (display_name) on public.profiles to authenticated;

create policy "recyclers_public_read" on public.recyclers for select to anon, authenticated using (true);
create policy "recyclers_admin_insert" on public.recyclers for insert to authenticated with check (public.is_admin());
create policy "recyclers_admin_update" on public.recyclers for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "recyclers_admin_delete" on public.recyclers for delete to authenticated using (public.is_admin());

create policy "devices_select_own" on public.devices for select to authenticated using (user_id = auth.uid());
create policy "devices_insert_own" on public.devices for insert to authenticated with check (user_id = auth.uid());
create policy "devices_update_own" on public.devices for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "devices_delete_own" on public.devices for delete to authenticated using (user_id = auth.uid());

create policy "handovers_select_involved" on public.handovers for select to authenticated using (
  user_id = auth.uid()
  or exists (select 1 from public.recyclers r where r.id = handovers.recycler_id and r.owner_id = auth.uid())
  or public.is_admin()
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('device-images', 'device-images', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy "device_images_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'device-images' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "device_images_select_own" on storage.objects for select to authenticated
  using (bucket_id = 'device-images' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "device_images_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'device-images' and (storage.foldername(name))[1] = auth.uid()::text);

create or replace function public.nearest_recyclers(
  p_lat double precision, p_lng double precision,
  p_category text default null, p_limit int default 5
)
returns table (
  id uuid, name text, address text, city text, lat double precision, lng double precision,
  accepted_categories text[], authorization_ref text, contact_phone text,
  verified boolean, distance_km double precision
)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.name, r.address, r.city, r.lat, r.lng, r.accepted_categories,
         r.authorization_ref, r.contact_phone, r.verified,
         6371 * 2 * asin(least(1, sqrt(
           power(sin(radians(r.lat - p_lat) / 2), 2) +
           cos(radians(p_lat)) * cos(radians(r.lat)) * power(sin(radians(r.lng - p_lng) / 2), 2)
         ))) as distance_km
  from public.recyclers r
  where p_category is null or p_category = any (r.accepted_categories)
  order by distance_km asc
  limit greatest(1, least(p_limit, 25));
$$;

create or replace function public.create_handover(p_device_id uuid, p_recycler_id uuid)
returns public.handovers
language plpgsql security definer set search_path = ''
as $$
declare
  v_prev text; v_code text; v_ts timestamptz; v_hash text; v_row public.handovers;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if not exists (select 1 from public.devices where id = p_device_id and user_id = auth.uid()) then
    raise exception 'device not found';
  end if;
  if not exists (select 1 from public.recyclers where id = p_recycler_id) then
    raise exception 'recycler not found';
  end if;
  if exists (select 1 from public.handovers where device_id = p_device_id and status <> 'cancelled') then
    raise exception 'handover already exists for this device';
  end if;

  perform pg_advisory_xact_lock(727001);
  select receipt_hash into v_prev from public.handovers order by seq desc limit 1;
  v_prev := coalesce(v_prev, 'GENESIS');
  v_code := upper(encode(extensions.gen_random_bytes(4), 'hex'));
  v_ts := clock_timestamp();
  v_hash := encode(extensions.digest(convert_to(
    v_prev || '|' || v_code || '|' || p_device_id::text || '|' || p_recycler_id::text || '|' ||
    to_char(v_ts at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), 'utf8'), 'sha256'), 'hex');

  insert into public.handovers (device_id, recycler_id, user_id, receipt_code, receipt_hash, prev_hash, created_at)
  values (p_device_id, p_recycler_id, auth.uid(), v_code, v_hash, v_prev, v_ts)
  returning * into v_row;

  update public.devices set status = 'handed_over' where id = p_device_id;
  return v_row;
end $$;

create or replace function public.verify_receipt(p_code text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'receipt_code', h.receipt_code, 'status', h.status,
    'created_at', h.created_at, 'received_at', h.received_at,
    'receipt_hash', h.receipt_hash, 'prev_hash', h.prev_hash,
    'device_type', d.device_type, 'brand', d.brand, 'decision', d.decision, 'hazards', d.hazards,
    'recycler_name', r.name, 'recycler_city', r.city,
    'authorization_ref', r.authorization_ref, 'recycler_verified', r.verified)
  from public.handovers h
  join public.devices d on d.id = h.device_id
  join public.recyclers r on r.id = h.recycler_id
  where h.receipt_code = upper(trim(p_code));
$$;

create or replace function public.confirm_receipt(p_code text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_h public.handovers;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select h.* into v_h from public.handovers h where h.receipt_code = upper(trim(p_code));
  if not found then raise exception 'receipt not found'; end if;
  if not (public.is_admin() or exists (
    select 1 from public.recyclers r where r.id = v_h.recycler_id and r.owner_id = auth.uid()
  )) then raise exception 'not allowed to confirm this receipt'; end if;
  update public.handovers set status = 'received', received_at = now()
   where id = v_h.id and status = 'pending';
  return public.verify_receipt(p_code);
end $$;

create or replace function public.verify_chain()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  r record; v_prev text := 'GENESIS'; v_calc text; v_n int := 0;
begin
  for r in select * from public.handovers order by seq asc loop
    v_calc := encode(extensions.digest(convert_to(
      v_prev || '|' || r.receipt_code || '|' || r.device_id::text || '|' || r.recycler_id::text || '|' ||
      to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), 'utf8'), 'sha256'), 'hex');
    if r.prev_hash <> v_prev or r.receipt_hash <> v_calc then
      return jsonb_build_object('valid', false, 'checked', v_n, 'broken_at', r.receipt_code);
    end if;
    v_prev := r.receipt_hash; v_n := v_n + 1;
  end loop;
  return jsonb_build_object('valid', true, 'checked', v_n);
end $$;

create or replace function public.get_impact_summary()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'devices_scanned', (select count(*) from public.devices),
    'by_decision', coalesce((select jsonb_object_agg(decision, c) from
        (select decision, count(*) c from public.devices where decision is not null group by decision) t), '{}'::jsonb),
    'handovers_created', (select count(*) from public.handovers where status <> 'cancelled'),
    'handovers_confirmed', (select count(*) from public.handovers where status = 'received'),
    'est_kg_routed', coalesce((select sum(d.est_weight_kg) from public.devices d
        join public.handovers h on h.device_id = d.id where h.status <> 'cancelled'), 0),
    'est_kg_confirmed', coalesce((select sum(d.est_weight_kg) from public.devices d
        join public.handovers h on h.device_id = d.id where h.status = 'received'), 0),
    'hazardous_items_routed', (select count(*) from public.devices d
        join public.handovers h on h.device_id = d.id
        where h.status <> 'cancelled' and cardinality(d.hazards) > 0)
  );
$$;

revoke execute on function public.create_handover(uuid, uuid) from public, anon;
revoke execute on function public.confirm_receipt(text) from public, anon;
revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.create_handover(uuid, uuid) to authenticated;
grant execute on function public.confirm_receipt(text) to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.nearest_recyclers(double precision, double precision, text, int) to anon, authenticated;
grant execute on function public.verify_receipt(text) to anon, authenticated;
grant execute on function public.verify_chain() to anon, authenticated;
grant execute on function public.get_impact_summary() to anon, authenticated;
