-- The owner dashboard over any run of business days (today, yesterday, 7 days, a month), with the
-- run of the same length just before it to compare against: gross and net sales, GST, discounts,
-- payment modes, order types (Zomato and Swiggy apart), a day-by-day trend of at least 14 days,
-- best and slowest items, expenses and each outlet. Security invoker: row level security decides
-- which outlets the reader adds up, exactly as for sales_summary.
create function public.dashboard_range(p_org uuid, p_from date, p_to date, p_outlet uuid default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with bills as (
    select o.* from public.orders o
    join public.outlets x on x.id = o.outlet_id and not x.is_store
    where o.org_id = p_org and o.business_date between p_from and p_to
      and (p_outlet is null or o.outlet_id = p_outlet)
  ),
  paid as (select * from bills where status = 'paid'),
  prev as (
    select o.total_paise from public.orders o
    join public.outlets x on x.id = o.outlet_id and not x.is_store
    where o.org_id = p_org and o.status = 'paid'
      and o.business_date between p_from - (p_to - p_from + 1) and p_from - 1
      and (p_outlet is null or o.outlet_id = p_outlet)
  ),
  trend as (
    select o.business_date as day, sum(o.total_paise) as sales, count(*) as bills
    from public.orders o
    join public.outlets x on x.id = o.outlet_id and not x.is_store
    where o.org_id = p_org and o.status = 'paid'
      and o.business_date between least(p_from, p_to - 13) and p_to
      and (p_outlet is null or o.outlet_id = p_outlet)
    group by o.business_date
  ),
  items as (
    select i.name, sum(i.qty) as qty, sum(i.line_total_paise) as sales
    from public.order_items i join paid on paid.id = i.order_id
    group by i.name
  )
  select jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'salesPaise', (select coalesce(sum(total_paise), 0) from paid),
    'bills', (select count(*) from paid),
    'taxPaise', (select coalesce(sum(cgst_paise + sgst_paise), 0) from paid),
    'discountPaise', (select coalesce(sum(discount_paise), 0) from paid),
    'voids', (select count(*) from bills where status = 'void'),
    'voidPaise', (select coalesce(sum(total_paise), 0) from bills where status = 'void'),
    'prevSalesPaise', (select coalesce(sum(total_paise), 0) from prev),
    'prevBills', (select count(*) from prev),
    'payments', (
      select jsonb_build_object(
        'cash', coalesce(sum(p.amount_paise) filter (where p.mode::text = 'cash'), 0),
        'upi', coalesce(sum(p.amount_paise) filter (where p.mode::text = 'upi'), 0),
        'card', coalesce(sum(p.amount_paise) filter (where p.mode::text = 'card'), 0),
        'online', coalesce(sum(p.amount_paise) filter (where p.mode::text = 'online'), 0),
        'due', coalesce(sum(p.amount_paise) filter (where p.mode::text = 'due'), 0),
        'advance', coalesce(sum(p.amount_paise) filter (where p.mode::text = 'advance'), 0)
      )
      from public.payments p join paid on paid.id = p.order_id
    ),
    'byType', coalesce((
      select jsonb_agg(jsonb_build_object('type', t.kind, 'bills', t.bills, 'salesPaise', t.sales)
                       order by t.sales desc, t.kind)
      from (
        select coalesce(channel, order_type) as kind, count(*) as bills, sum(total_paise) as sales
        from paid group by 1
      ) t
    ), '[]'::jsonb),
    'byDay', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', d.day, 'salesPaise', coalesce(t.sales, 0), 'bills', coalesce(t.bills, 0)
      ) order by d.day)
      from (
        select g::date as day
        from generate_series(least(p_from, p_to - 13), p_to, interval '1 day') g
      ) d
      left join trend t on t.day = d.day
    ), '[]'::jsonb),
    'topItems', coalesce((
      select jsonb_agg(jsonb_build_object('name', t.name, 'qty', t.qty, 'salesPaise', t.sales)
                       order by t.sales desc, t.name)
      from (select * from items order by sales desc, name limit 8) t
    ), '[]'::jsonb),
    'lowItems', coalesce((
      select jsonb_agg(jsonb_build_object('name', t.name, 'qty', t.qty, 'salesPaise', t.sales)
                       order by t.qty, t.sales, t.name)
      from (select * from items order by qty, sales, name limit 5) t
    ), '[]'::jsonb),
    'expensesPaise', (
      select coalesce(sum(e.amount_paise), 0) from public.expenses e
      where e.org_id = p_org and e.deleted_at is null
        and e.spent_on between p_from and p_to
        and (p_outlet is null or e.outlet_id = p_outlet)
    ),
    'outlets', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'name', x.name, 'code', x.code,
        'salesPaise', coalesce(s.sales, 0), 'bills', coalesce(s.bills, 0), 'lastBillAt', s.last_at
      ) order by coalesce(s.sales, 0) desc, x.name)
      from public.outlets x
      left join (
        select outlet_id, sum(total_paise) as sales, count(*) as bills, max(created_at) as last_at
        from paid group by outlet_id
      ) s on s.outlet_id = x.id
      where x.org_id = p_org and x.is_active and not x.is_store
        and (p_outlet is null or x.id = p_outlet)
    ), '[]'::jsonb)
  );
$$;

revoke execute on function public.dashboard_range from public, anon;
grant execute on function public.dashboard_range to authenticated;
