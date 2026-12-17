-- Group items from one photo
alter table public.devices add column if not exists scan_id uuid;
create index if not exists devices_scan_idx on public.devices (scan_id);

-- One receipt can cover several devices
create table if not exists public.handover_items (
  handover_id uuid not null references public.handovers(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  primary key (handover_id, device_id)
);
create index if not exists handover_items_device_idx on public.handover_items (device_id);
alter table public.handover_items enable row level security;
create policy "handover_items_select_involved" on public.handover_items for select to authenticated
  using (exists (select 1 from public.handovers h where h.id = handover_items.handover_id));

insert into public.handover_items (handover_id, device_id)
select id, device_id from public.handovers
on conflict do nothing;

-- Batch handover. A single device hashes exactly as before, so old receipts still verify.
create or replace function public.create_handover_batch(p_device_ids uuid[], p_recycler_id uuid)
returns public.handovers
language plpgsql security definer set search_path = ''
as $$
declare
  v_ids uuid[]; v_n int; v_first uuid; v_comp text;
  v_prev text; v_code text; v_ts timestamptz; v_hash text; v_row public.handovers;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select array_agg(distinct x) into v_ids from unnest(p_device_ids) x;
  v_n := coalesce(cardinality(v_ids), 0);
  if v_n = 0 then raise exception 'no devices selected'; end if;
  if v_n > 25 then raise exception 'too many devices in one handover'; end if;
  if (select count(*) from public.devices where id = any (v_ids) and user_id = auth.uid()) <> v_n then
    raise exception 'device not found';
  end if;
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
  values (v_first, p_recycler_id, auth.uid(), v_code, v_hash, v_prev, v_ts)
  returning * into v_row;

  insert into public.handover_items (handover_id, device_id)
  select v_row.id, x from unnest(v_ids) x;

  update public.devices set status = 'handed_over' where id = any (v_ids);
  return v_row;
end $$;

revoke execute on function public.create_handover_batch(uuid[], uuid) from public, anon;
grant execute on function public.create_handover_batch(uuid[], uuid) to authenticated;

create or replace function public.create_handover(p_device_id uuid, p_recycler_id uuid)
returns public.handovers
language plpgsql security definer set search_path = ''
as $$
begin
  return public.create_handover_batch(array[p_device_id], p_recycler_id);
end $$;

create or replace function public.verify_chain()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  r record; v_prev text := 'GENESIS'; v_calc text; v_comp text; v_n int := 0;
begin
  for r in select * from public.handovers order by seq asc loop
    select string_agg(device_id::text, ',' order by device_id::text) into v_comp
      from public.handover_items where handover_id = r.id;
    v_comp := coalesce(v_comp, r.device_id::text);
    v_calc := encode(extensions.digest(convert_to(
      v_prev || '|' || r.receipt_code || '|' || v_comp || '|' || r.recycler_id::text || '|' ||
      to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), 'utf8'), 'sha256'), 'hex');
    if r.prev_hash <> v_prev or r.receipt_hash <> v_calc then
      return jsonb_build_object('valid', false, 'checked', v_n, 'broken_at', r.receipt_code);
    end if;
    v_prev := r.receipt_hash; v_n := v_n + 1;
  end loop;
  return jsonb_build_object('valid', true, 'checked', v_n);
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
    'items', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'device_type', di.device_type, 'brand', di.brand, 'decision', di.decision,
        'hazards', di.hazards, 'quantity', coalesce(nullif(di.ai_output->>'quantity', '')::int, 1)
      ) order by di.created_at), '[]'::jsonb)
      from public.handover_items hi join public.devices di on di.id = hi.device_id
      where hi.handover_id = h.id),
    'recycler_name', r.name, 'recycler_city', r.city,
    'authorization_ref', r.authorization_ref, 'recycler_verified', r.verified)
  from public.handovers h
  join public.devices d on d.id = h.device_id
  join public.recyclers r on r.id = h.recycler_id
  where h.receipt_code = upper(trim(p_code));
$$;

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
    'items_routed', (select count(*) from public.handover_items hi
        join public.handovers h on h.id = hi.handover_id where h.status <> 'cancelled'),
    'est_kg_routed', coalesce((select sum(d.est_weight_kg) from public.handover_items hi
        join public.handovers h on h.id = hi.handover_id
        join public.devices d on d.id = hi.device_id where h.status <> 'cancelled'), 0),
    'est_kg_confirmed', coalesce((select sum(d.est_weight_kg) from public.handover_items hi
        join public.handovers h on h.id = hi.handover_id
        join public.devices d on d.id = hi.device_id where h.status = 'received'), 0),
    'hazardous_items_routed', (select count(*) from public.handover_items hi
        join public.handovers h on h.id = hi.handover_id
        join public.devices d on d.id = hi.device_id
        where h.status <> 'cancelled' and cardinality(d.hazards) > 0)
  );
$$;
