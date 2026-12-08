-- Inventory v2, step C: the opening–closing stock report (docs/PARITY_PLAN.md §5).
--
-- Per material at one outlet over business days [from, to]: what was there at the start, every
-- way it came in or went out, and what should be there at the end. Quantities are in the
-- material's own unit (g, ml, pc). Sales, wastage and count differences are valued at what the
-- stock cost when it moved; opening and closing stock at today's cost.

create function public.stock_report(p_outlet uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_outlet public.outlets := private.runs_outlet(p_outlet);
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'Pick up to 400 days.' using errcode = '22023';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'materialId', m.id,
             'name', m.name,
             'unit', m.unit,
             'madeHere', m.batch_yield is not null,
             'costPaisePerUnit', m.cost_paise_per_unit,
             'opening', coalesce(t.opening, 0),
             'purchased', coalesce(t.purchased, 0),
             'received', coalesce(t.received, 0),
             'made', coalesce(t.made, 0),
             'sold', coalesce(t.sold, 0),
             'usedInBatches', coalesce(t.batches, 0),
             'wasted', coalesce(t.wasted, 0),
             'sent', coalesce(t.sent, 0),
             'countDifference', coalesce(t.counted, 0),
             'closing', coalesce(t.opening, 0) + coalesce(t.moved, 0),
             'soldCostPaise', round(coalesce(t.sold_cost, 0))::bigint,
             'wastedCostPaise', round(coalesce(t.wasted_cost, 0))::bigint,
             'countCostPaise', round(coalesce(t.counted_cost, 0))::bigint,
             'openingValuePaise', round(coalesce(t.opening, 0) * m.cost_paise_per_unit)::bigint,
             'closingValuePaise',
               round((coalesce(t.opening, 0) + coalesce(t.moved, 0)) * m.cost_paise_per_unit)::bigint
           ) order by m.name)
    from public.raw_materials m
    left join lateral (
      select
        sum(s.qty) filter (where s.business_date < p_from) as opening,
        sum(s.qty) filter (where s.business_date >= p_from) as moved,
        count(*) filter (where s.business_date >= p_from) as changes,
        sum(s.qty) filter (where s.business_date >= p_from and s.kind = 'purchase') as purchased,
        sum(s.qty) filter (where s.business_date >= p_from and s.kind = 'transfer_in') as received,
        sum(s.qty) filter (where s.business_date >= p_from and s.kind = 'production_in') as made,
        -sum(s.qty) filter (where s.business_date >= p_from and s.kind in ('sale', 'void')) as sold,
        -sum(s.qty) filter (where s.business_date >= p_from and s.kind = 'production_out') as batches,
        -sum(s.qty) filter (where s.business_date >= p_from and s.kind = 'wastage') as wasted,
        -sum(s.qty) filter (where s.business_date >= p_from and s.kind = 'transfer_out') as sent,
        -- Counts and opening-stock entries record the difference from what the books said.
        sum(s.qty) filter (where s.business_date >= p_from and s.kind in ('count', 'opening')) as counted,
        -sum(s.qty * s.unit_cost_paise) filter (where s.business_date >= p_from and s.kind in ('sale', 'void')) as sold_cost,
        -sum(s.qty * s.unit_cost_paise) filter (where s.business_date >= p_from and s.kind = 'wastage') as wasted_cost,
        sum(s.qty * s.unit_cost_paise) filter (where s.business_date >= p_from and s.kind in ('count', 'opening')) as counted_cost
      from public.stock_movements s
      where s.outlet_id = v_outlet.id and s.raw_material_id = m.id and s.business_date <= p_to
    ) t on true
    -- Materials no longer used still show when they moved in these days.
    where m.org_id = v_outlet.org_id and (m.is_active or coalesce(t.changes, 0) > 0)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.stock_report from public, anon;
grant execute on function public.stock_report to authenticated;
