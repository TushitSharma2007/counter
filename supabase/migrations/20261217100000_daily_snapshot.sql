-- Daily snapshot (owner dashboard): one business day next to the same weekday in the three
-- weeks before, per outlet. Paid bills only; Zomato and Swiggy bills count in sales and orders
-- but not in the mobile capture rate (they never carry the customer's number). The store sells
-- nothing, so it is left out. Row level security decides which outlets a reader sees.
create function public.daily_snapshot(p_org uuid, p_day date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', x.id, 'name', x.name, 'code', x.code,
    'days', (
      select jsonb_agg(jsonb_build_object(
        'day', d.day,
        'salesPaise', coalesce(s.sales, 0),
        'bills', coalesce(s.bills, 0),
        'counterBills', coalesce(s.counter_bills, 0),
        'withPhone', coalesce(s.with_phone, 0)
      ) order by d.day desc)
      from (select p_day - (7 * w) as day from generate_series(0, 3) w) d
      left join (
        select o.business_date,
               sum(o.total_paise) as sales,
               count(*) as bills,
               count(*) filter (where o.gst_scheme <> 'platform') as counter_bills,
               count(*) filter (where o.gst_scheme <> 'platform' and o.customer_phone is not null)
                 as with_phone
        from public.orders o
        where o.org_id = p_org and o.outlet_id = x.id and o.status = 'paid'
          and o.business_date in (p_day, p_day - 7, p_day - 14, p_day - 21)
        group by o.business_date
      ) s on s.business_date = d.day
    )
  ) order by x.name), '[]'::jsonb)
  from public.outlets x
  where x.org_id = p_org and x.is_active and not x.is_store;
$$;

revoke execute on function public.daily_snapshot from public, anon;
grant execute on function public.daily_snapshot to authenticated;
