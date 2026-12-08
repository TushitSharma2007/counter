-- Inventory v2, part 1: profit by item. Each sale's stock movement now says which bill line it
-- came from, so an item's cost is what its stock cost when it was sold (not today's price).
-- item_profit() adds up, per item and size over some days: how many sold, what they brought in
-- without GST and after discounts, and what they cost.

alter table public.stock_movements add column order_item_id uuid;
create index stock_movements_order_item_id_idx on public.stock_movements (order_item_id)
  where order_item_id is not null;

create or replace function private.stock_for_sale()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_variant uuid;
  v_day date;
begin
  if new.item_id is null then
    return new;
  end if;
  select business_date into v_day from public.orders where id = new.order_id;
  select id into v_variant from public.item_variants
  where item_id = new.item_id and name = new.variant_name;

  insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise,
                                      order_id, order_item_id, created_by, business_date)
  select new.org_id, new.outlet_id, r.raw_material_id, 'sale', -sum(r.qty) * new.qty,
         m.cost_paise_per_unit, new.order_id, new.id, null, v_day
  from (
    -- The size's own recipe when it has one, otherwise the item's.
    select raw_material_id, qty from public.recipe_lines
    where item_id = new.item_id
      and (case when v_variant is not null and exists (
                  select 1 from public.recipe_lines where item_id = new.item_id and variant_id = v_variant)
                then variant_id = v_variant else variant_id is null end)
    union all
    -- Add-ons chosen on this line.
    select rl.raw_material_id, rl.qty from public.recipe_lines rl
    where rl.modifier_id in (
      select (m ->> 'id')::uuid from jsonb_array_elements(coalesce(new.modifiers, '[]')) m
      where (m ->> 'id') ~ '^[0-9a-f-]{36}$'
    )
  ) r
  join public.raw_materials m on m.id = r.raw_material_id
  group by r.raw_material_id, m.cost_paise_per_unit;
  return new;
end;
$$;

create or replace function private.stock_back_on_void()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'void' and old.status = 'paid' then
    insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise,
                                        order_id, order_item_id, reason, created_by, business_date)
    select org_id, outlet_id, raw_material_id, 'void', -qty, unit_cost_paise, order_id, order_item_id,
           'Bill ' || new.bill_number || ' voided', null, new.business_date
    from public.stock_movements
    where order_id = new.id and kind = 'sale';
  end if;
  return new;
end;
$$;

-- Earlier sales: link what can be linked (a bill with one line of an item is unambiguous).
update public.stock_movements m set order_item_id = i.id
from public.order_items i
where m.order_item_id is null and m.kind in ('sale', 'void') and m.order_id = i.order_id
  and (select count(*) from public.order_items x where x.order_id = i.order_id and x.item_id is not null) = 1
  and i.item_id is not null;

/**
 * Per item and size, over [from, to] (business days), paid bills only: qty sold, revenue without
 * GST after discounts, cost from the stock movements those sales made, and how many sold with no
 * recipe (so no cost). Owners and managers; security invoker, so managers see their outlets.
 */
create function public.item_profit(p_org uuid, p_from date, p_to date, p_outlet uuid default null)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not private.has_org_role(p_org, '{owner,manager}') then
    raise exception 'Only owners and managers see profit' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 400 then
    raise exception 'Pick up to 400 days' using errcode = '22023';
  end if;
  return coalesce((
    with paid as (
      select o.* from public.orders o
      where o.org_id = p_org and o.status = 'paid' and o.business_date between p_from and p_to
        and (p_outlet is null or o.outlet_id = p_outlet)
    ),
    lines as (
      select i.*, p.gst_scheme, p.prices_include_tax,
             i.line_total_paise - i.discount_paise as after_own,
             p.discount_paise - sum(i.discount_paise) over (partition by i.order_id) as bill_disc,
             sum(i.line_total_paise - i.discount_paise) over (partition by i.order_id) as order_net
      from public.order_items i join paid p on p.id = i.order_id
    ),
    net as (
      select l.*,
             l.after_own - case when l.order_net > 0
               then round(l.bill_disc::numeric * l.after_own / l.order_net)::bigint else 0 end as net_paise
      from lines l
    ),
    costed as (
      select n.*,
             case when n.gst_scheme = 'regular' and n.prices_include_tax and n.tax_rate_bp > 0
                  then round(n.net_paise * 10000.0 / (10000 + n.tax_rate_bp))::bigint
                  else n.net_paise end as revenue,
             c.cost
      from net n
      left join lateral (
        select sum(-m.qty * m.unit_cost_paise) as cost
        from public.stock_movements m
        where m.order_item_id = n.id and m.kind = 'sale'
      ) c on true
    )
    select jsonb_agg(jsonb_build_object(
      'itemId', x.item_id, 'name', x.name, 'variantName', x.variant_name, 'qty', x.qty,
      'revenuePaise', x.revenue, 'costPaise', x.cost, 'uncostedQty', x.uncosted
    ) order by x.revenue desc, x.name)
    from (
      select item_id, name, variant_name, sum(qty)::int as qty, sum(revenue)::bigint as revenue,
             round(coalesce(sum(cost), 0))::bigint as cost,
             coalesce(sum(qty) filter (where cost is null), 0)::int as uncosted
      from costed
      group by item_id, name, variant_name
      limit 500
    ) x
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.item_profit from public, anon;
grant execute on function public.item_profit to authenticated;
