-- Scans made from the built-in sample photos are tagged ai_output.sample = true.
-- They are left out of the accuracy numbers and counted separately on the Impact page.
create or replace function public.get_eval_summary()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with d as (
    select
      ai_output->>'device_type' as predicted,
      coalesce(user_corrections->'device_type'->>'to', device_type) as final_type,
      coalesce(user_corrections ? 'device_type', false) as type_corrected,
      coalesce(user_corrections ? 'condition', false) as cond_corrected,
      coalesce((ai_output->'confidence'->>'device_type')::numeric, 0) as conf
    from public.devices
    where ai_output is not null and ai_output ? 'device_type'
      and coalesce(ai_output->>'sample', 'false') <> 'true'
  ),
  banded as (
    select *,
      case when conf >= 0.9 then 3 when conf >= 0.7 then 2 else 1 end as band_order,
      case when conf >= 0.9 then '90-100%' when conf >= 0.7 then '70-89%' else 'under 70%' end as band
    from d
  )
  select jsonb_build_object(
    'scans', (select count(*) from d),
    'type_kept', (select count(*) from d where not type_corrected),
    'condition_kept', (select count(*) from d where not cond_corrected),
    'by_confidence', coalesce((
      select jsonb_agg(jsonb_build_object('band', band, 'scans', n, 'kept', kept) order by band_order desc)
      from (select band, band_order, count(*) n, count(*) filter (where not type_corrected) kept
            from banded group by band, band_order) x
    ), '[]'::jsonb),
    'common_mistakes', coalesce((
      select jsonb_agg(jsonb_build_object('predicted', predicted, 'corrected_to', final_type, 'count', n))
      from (select predicted, final_type, count(*) n from d where type_corrected
            group by predicted, final_type order by n desc limit 8) m
    ), '[]'::jsonb)
  );
$$;

create or replace function public.get_impact_summary()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'devices_scanned', (select count(*) from public.devices),
    'sample_scans', (select count(*) from public.devices where ai_output->>'sample' = 'true'),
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
