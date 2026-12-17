alter table public.devices drop constraint if exists devices_status_check;
alter table public.devices add constraint devices_status_check
  check (status in ('identified','decided','pooled','handed_over'));

create table public.collection_points (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  kind text not null default 'campus' check (kind in ('campus','society','shop','other')),
  city text,
  lat double precision not null,
  lng double precision not null,
  target_kg numeric not null default 10,
  recycler_id uuid references public.recyclers(id),
  owner_id uuid references auth.users(id) on delete set null,
  is_demo boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.collection_points enable row level security;
create policy "collection_points_public_read" on public.collection_points for select to anon, authenticated using (true);
create policy "collection_points_admin_write" on public.collection_points for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create table public.pool_entries (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null unique references public.devices(id) on delete cascade,
  collection_point_id uuid not null references public.collection_points(id),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  drop_code text not null,
  status text not null default 'pledged' check (status in ('pledged','collected','dispatched','cancelled')),
  handover_id uuid references public.handovers(id),
  created_at timestamptz not null default now(),
  collected_at timestamptz
);
create index pool_entries_point_idx on public.pool_entries (collection_point_id, status);
create index pool_entries_code_idx on public.pool_entries (drop_code);
alter table public.pool_entries enable row level security;
create policy "pool_entries_select_involved" on public.pool_entries for select to authenticated using (
  user_id = auth.uid() or public.is_admin()
  or exists (select 1 from public.collection_points c where c.id = pool_entries.collection_point_id and c.owner_id = auth.uid())
);

-- Internal: issues a hash-chained receipt for a set of devices. Not callable from the API.
create or replace function public._issue_handover(p_device_ids uuid[], p_recycler_id uuid, p_user uuid)
returns public.handovers
language plpgsql security definer set search_path = ''
as $$
declare
  v_ids uuid[]; v_n int; v_first uuid; v_comp text;
  v_prev text; v_code text; v_ts timestamptz; v_hash text; v_row public.handovers;
begin
  select array_agg(distinct x) into v_ids from unnest(p_device_ids) x;
  v_n := coalesce(cardinality(v_ids), 0);
  if v_n = 0 then raise exception 'no devices selected'; end if;
  if v_n > 100 then raise exception 'too many devices in one handover'; end if;
  if not exists (select 1 from public.recyclers where id = p_recycler_id) then
    raise exception 'recycler not found';
  end if;
  if exists (
    select 1 from public.handover_items hi join public.handovers h on h.id = hi.handover_id
    where hi.device_id = any (v_ids) and h.status <> 'cancelled'
  ) then raise exception 'a selected device already has a handover'; end if;

  select string_agg(x::text, ',' order by x::text) into v_comp from unnest(v_ids) x;
  select x into v_first from unnest(v_ids) x order by x::text limit 1;

  perform pg_advisory_xact_lock(727001);
  select receipt_hash into v_prev from public.handovers order by seq desc limit 1;
  v_prev := coalesce(v_prev, 'GENESIS');
  v_code := upper(encode(extensions.gen_random_bytes(4), 'hex'));
  v_ts := clock_timestamp();
  v_hash := encode(extensions.digest(convert_to(
    v_prev || '|' || v_code || '|' || v_comp || '|' || p_recycler_id::text || '|' ||
    to_char(v_ts at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), 'utf8'), 'sha256'), 'hex');

  insert into public.handovers (device_id, recycler_id, user_id, receipt_code, receipt_hash, prev_hash, created_at)
  values (v_first, p_recycler_id, p_user, v_code, v_hash, v_prev, v_ts)
  returning * into v_row;

  insert into public.handover_items (handover_id, device_id)
  select v_row.id, x from unnest(v_ids) x;

  update public.devices set status = 'handed_over' where id = any (v_ids);
  return v_row;
end $$;
revoke execute on function public._issue_handover(uuid[], uuid, uuid) from public, anon, authenticated;

create or replace function public.create_handover_batch(p_device_ids uuid[], p_recycler_id uuid)
returns public.handovers
language plpgsql security definer set search_path = ''
as $$
declare v_ids uuid[]; v_n int;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select array_agg(distinct x) into v_ids from unnest(p_device_ids) x;
  v_n := coalesce(cardinality(v_ids), 0);
  if v_n = 0 then raise exception 'no devices selected'; end if;
  if v_n > 25 then raise exception 'too many devices in one handover'; end if;
  if (select count(*) from public.devices where id = any (v_ids) and user_id = auth.uid()) <> v_n then
    raise exception 'device not found';
  end if;
  if exists (select 1 from public.pool_entries where device_id = any (v_ids) and status <> 'cancelled') then
    raise exception 'a selected device is already in a pooled pickup';
  end if;
  return public._issue_handover(v_ids, p_recycler_id, auth.uid());
end $$;

create or replace function public.pledge_to_point(p_device_ids uuid[], p_point_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_ids uuid[]; v_n int; v_code text;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select array_agg(distinct x) into v_ids from unnest(p_device_ids) x;
  v_n := coalesce(cardinality(v_ids), 0);
  if v_n = 0 then raise exception 'no devices selected'; end if;
  if v_n > 25 then raise exception 'too many devices in one drop'; end if;
  if not exists (select 1 from public.collection_points where id = p_point_id and active) then
    raise exception 'collection point not found';
  end if;
  if (select count(*) from public.devices where id = any (v_ids) and user_id = auth.uid()) <> v_n then
    raise exception 'device not found';
  end if;
  if exists (
    select 1 from public.handover_items hi join public.handovers h on h.id = hi.handover_id
    where hi.device_id = any (v_ids) and h.status <> 'cancelled'
  ) then raise exception 'a selected device already has a handover'; end if;
  if exists (select 1 from public.pool_entries where device_id = any (v_ids) and status <> 'cancelled') then
    raise exception 'a selected device is already pledged to a collection point';
  end if;

  v_code := upper(encode(extensions.gen_random_bytes(3), 'hex'));
  insert into public.pool_entries (device_id, collection_point_id, user_id, drop_code)
  select x, p_point_id, auth.uid(), v_code from unnest(v_ids) x;
  update public.devices set status = 'pooled' where id = any (v_ids);
  return jsonb_build_object('drop_code', v_code, 'items', v_n);
end $$;

create or replace function public.collector_lookup(p_code text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_code text := upper(trim(p_code)); v_res jsonb;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select jsonb_build_object(
    'drop_code', v_code, 'point_id', c.id, 'point_name', c.name,
    'items', jsonb_agg(jsonb_build_object(
      'device_type', d.device_type, 'brand', d.brand,
      'quantity', coalesce(nullif(d.ai_output->>'quantity', '')::int, 1),
      'weight_kg', d.est_weight_kg, 'hazards', d.hazards, 'status', pe.status
    ) order by d.created_at))
  into v_res
  from public.pool_entries pe
  join public.devices d on d.id = pe.device_id
  join public.collection_points c on c.id = pe.collection_point_id
  where pe.drop_code = v_code and pe.status <> 'cancelled'
    and (c.owner_id = auth.uid() or public.is_admin())
  group by c.id, c.name;
  return v_res;
end $$;

create or replace function public.collector_confirm(p_code text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_code text := upper(trim(p_code)); v_n int;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  update public.pool_entries pe set status = 'collected', collected_at = now()
  from public.collection_points c
  where pe.collection_point_id = c.id and pe.drop_code = v_code and pe.status = 'pledged'
    and (c.owner_id = auth.uid() or public.is_admin());
  get diagnostics v_n = row_count;
  if v_n = 0 and public.collector_lookup(v_code) is null then
    raise exception 'code not found for your collection points';
  end if;
  return public.collector_lookup(v_code);
end $$;

create or replace function public.dispatch_pool(p_point_id uuid, p_recycler_id uuid)
returns public.handovers
language plpgsql security definer set search_path = ''
as $$
declare v_ids uuid[]; v_row public.handovers;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if not exists (
    select 1 from public.collection_points where id = p_point_id and (owner_id = auth.uid() or public.is_admin())
  ) then raise exception 'not allowed to dispatch for this collection point'; end if;
  select array_agg(device_id) into v_ids from public.pool_entries
   where collection_point_id = p_point_id and status = 'collected';
  if v_ids is null then raise exception 'nothing has been collected to dispatch yet'; end if;
  v_row := public._issue_handover(v_ids, p_recycler_id, auth.uid());
  update public.pool_entries set status = 'dispatched', handover_id = v_row.id
   where collection_point_id = p_point_id and status = 'collected' and device_id = any (v_ids);
  return v_row;
end $$;

create or replace function public.get_device_pool_status(p_device_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'status', pe.status, 'drop_code', pe.drop_code,
    'point_name', c.name, 'point_city', c.city, 'receipt_code', h.receipt_code)
  from public.pool_entries pe
  join public.collection_points c on c.id = pe.collection_point_id
  join public.devices d on d.id = pe.device_id
  left join public.handovers h on h.id = pe.handover_id
  where pe.device_id = p_device_id and d.user_id = auth.uid() and pe.status <> 'cancelled';
$$;

create or replace function public.nearest_collection_points(
  p_lat double precision, p_lng double precision, p_limit int default 5
)
returns table (
  id uuid, name text, description text, kind text, city text, lat double precision, lng double precision,
  target_kg numeric, collected_kg numeric, pledged_kg numeric, is_demo boolean,
  recycler_name text, distance_km double precision
)
language sql stable security definer set search_path = ''
as $$
  select c.id, c.name, c.description, c.kind, c.city, c.lat, c.lng, c.target_kg,
    coalesce((select sum(d.est_weight_kg) from public.pool_entries pe join public.devices d on d.id = pe.device_id
              where pe.collection_point_id = c.id and pe.status = 'collected'), 0) as collected_kg,
    coalesce((select sum(d.est_weight_kg) from public.pool_entries pe join public.devices d on d.id = pe.device_id
              where pe.collection_point_id = c.id and pe.status = 'pledged'), 0) as pledged_kg,
    c.is_demo, r.name as recycler_name,
    6371 * 2 * asin(least(1, sqrt(
      power(sin(radians(c.lat - p_lat) / 2), 2) +
      cos(radians(p_lat)) * cos(radians(c.lat)) * power(sin(radians(c.lng - p_lng) / 2), 2)
    ))) as distance_km
  from public.collection_points c
  left join public.recyclers r on r.id = c.recycler_id
  where c.active
  order by distance_km asc
  limit greatest(1, least(p_limit, 25));
$$;

create or replace function public.verify_receipt(p_code text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'receipt_code', h.receipt_code, 'status', h.status,
    'created_at', h.created_at, 'received_at', h.received_at,
    'receipt_hash', h.receipt_hash, 'prev_hash', h.prev_hash,
    'device_type', d.device_type, 'brand', d.brand, 'decision', d.decision, 'hazards', d.hazards,
    'items', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'device_type', di.device_type, 'brand', di.brand, 'decision', di.decision,
        'hazards', di.hazards, 'quantity', coalesce(nullif(di.ai_output->>'quantity', '')::int, 1)
      ) order by di.created_at), '[]'::jsonb)
      from public.handover_items hi join public.devices di on di.id = hi.device_id
      where hi.handover_id = h.id),
    'collection_point', (
      select c.name from public.pool_entries pe
      join public.collection_points c on c.id = pe.collection_point_id
      where pe.handover_id = h.id limit 1),
    'recycler_name', r.name, 'recycler_city', r.city,
    'authorization_ref', r.authorization_ref, 'recycler_verified', r.verified)
  from public.handovers h
  join public.devices d on d.id = h.device_id
  join public.recyclers r on r.id = h.recycler_id
  where h.receipt_code = upper(trim(p_code));
$$;

revoke execute on function public.pledge_to_point(uuid[], uuid) from public, anon;
revoke execute on function public.collector_lookup(text) from public, anon;
revoke execute on function public.collector_confirm(text) from public, anon;
revoke execute on function public.dispatch_pool(uuid, uuid) from public, anon;
revoke execute on function public.get_device_pool_status(uuid) from public, anon;
grant execute on function public.pledge_to_point(uuid[], uuid) to authenticated;
grant execute on function public.collector_lookup(text) to authenticated;
grant execute on function public.collector_confirm(text) to authenticated;
grant execute on function public.dispatch_pool(uuid, uuid) to authenticated;
grant execute on function public.get_device_pool_status(uuid) to authenticated;
grant execute on function public.nearest_collection_points(double precision, double precision, int) to anon, authenticated;
