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

grant execute on function public.get_eval_summary() to anon, authenticated;
