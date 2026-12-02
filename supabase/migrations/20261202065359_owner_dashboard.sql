-- The live owner dashboard (CLAUDE.md §5 item 6). One RPC adds up a business day; the page
-- listens for bills through Realtime and asks again, so totals never stream row by row (§10).
--
-- security invoker: the reader's own row level security decides which outlets count, so an
-- owner sees every outlet and a manager only theirs.

create index orders_org_day_idx on public.orders (org_id, business_date);

create function public.sales_summary(p_org uuid, p_day date, p_outlet uuid default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with bills as (
    select o.* from public.orders o
    where o.org_id = p_org and o.business_date = p_day
      and (p_outlet is null or o.outlet_id = p_outlet)
  ),
  paid as (select * from bills where status = 'paid')
  select jsonb_build_object(
    'day', p_day,
    'salesPaise', (select coalesce(sum(total_paise), 0) from paid),
    'bills', (select count(*) from paid),
    'voids', (select count(*) from bills where status = 'void'),
    'voidPaise', (select coalesce(sum(total_paise), 0) from bills where status = 'void'),
    'lastWeekSalesPaise', (
      select coalesce(sum(o.total_paise), 0) from public.orders o
      where o.org_id = p_org and o.business_date = p_day - 7 and o.status = 'paid'
        and (p_outlet is null or o.outlet_id = p_outlet)
    ),
    'lastBillAt', (select max(created_at) from paid),
    'byHour', coalesce((
      select jsonb_agg(jsonb_build_object('hour', h.hour, 'salesPaise', h.sales, 'bills', h.bills)
                       order by h.hour)
      from (
        select extract(hour from created_at at time zone 'Asia/Kolkata')::int as hour,
               sum(total_paise) as sales, count(*) as bills
        from paid group by 1
      ) h
    ), '[]'::jsonb),
    'payments', (
      select jsonb_build_object(
        'cash', coalesce(sum(p.amount_paise) filter (where p.mode = 'cash'), 0),
        'upi', coalesce(sum(p.amount_paise) filter (where p.mode = 'upi'), 0),
        'card', coalesce(sum(p.amount_paise) filter (where p.mode = 'card'), 0)
      )
      from public.payments p join paid on paid.id = p.order_id
    ),
    'topItems', coalesce((
      select jsonb_agg(jsonb_build_object('name', t.name, 'qty', t.qty, 'salesPaise', t.sales)
                       order by t.sales desc, t.name)
      from (
        select i.name, sum(i.qty) as qty, sum(i.line_total_paise) as sales
        from public.order_items i join paid on paid.id = i.order_id
        group by i.name
        order by sales desc, i.name
        limit 8
      ) t
    ), '[]'::jsonb),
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
      where x.org_id = p_org and x.is_active and (p_outlet is null or x.id = p_outlet)
    ), '[]'::jsonb)
  );
$$;

grant execute on function public.sales_summary to authenticated;

-- Realtime: bills arriving or being voided. Row level security applies to who hears what.
alter publication supabase_realtime add table public.orders;
