-- Reports v2 (docs/PARITY_PLAN.md §6): what sales_report leaves out, for the executive summary and
-- the new tables. Payment modes with dues and advances, money received against dues and
-- advances, expenses, drawers (cash position), order types, sizes sold (variation summary),
-- counters (device summary) and items taken off kitchen tickets (cancelled KOTs).
--
-- security invoker, like sales_report: the reader's own row level security decides what counts.

create or replace function public.report_extras(p_org uuid, p_from date, p_to date, p_outlet uuid default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with bills as (
    select o.* from public.orders o
    where o.org_id = p_org and o.business_date between p_from and p_to
      and (p_outlet is null or o.outlet_id = p_outlet)
  ),
  paid as (select * from bills where status = 'paid'),
  lines as (
    select i.*,
           i.line_total_paise - i.discount_paise as after_own,
           p.discount_paise - sum(i.discount_paise) over (partition by i.order_id) as bill_disc,
           sum(i.line_total_paise - i.discount_paise) over (partition by i.order_id) as order_net
    from public.order_items i join paid p on p.id = i.order_id
  ),
  net_lines as (
    select l.*,
           l.after_own - case when l.order_net > 0
             then round(l.bill_disc::numeric * l.after_own / l.order_net)::bigint else 0 end as net_paise
    from lines l
  ),
  receipts as (
    select r.* from public.customer_receipts r
    where r.org_id = p_org and r.business_date between p_from and p_to
      and (p_outlet is null or r.outlet_id = p_outlet)
  ),
  spent as (
    select e.* from public.expenses e
    where e.org_id = p_org and e.spent_on between p_from and p_to and e.deleted_at is null
      and (p_outlet is null or e.outlet_id = p_outlet)
  ),
  drawers as (
    select s.* from public.shifts s
    where s.org_id = p_org and s.business_date between p_from and p_to
      and (p_outlet is null or s.outlet_id = p_outlet)
  )
  select jsonb_build_object(
    'payments', (
      select jsonb_build_object(
        'cash', coalesce(sum(pay.amount_paise) filter (where pay.mode::text = 'cash'), 0),
        'upi', coalesce(sum(pay.amount_paise) filter (where pay.mode::text = 'upi'), 0),
        'card', coalesce(sum(pay.amount_paise) filter (where pay.mode::text = 'card'), 0),
        'due', coalesce(sum(pay.amount_paise) filter (where pay.mode::text = 'due'), 0),
        'advance', coalesce(sum(pay.amount_paise) filter (where pay.mode::text = 'advance'), 0))
      from public.payments pay join paid on paid.id = pay.order_id
    ),
    'receipts', (
      select jsonb_build_object(
        'duesPaise', coalesce(sum(amount_paise) filter (where kind = 'due'), 0),
        'advancesPaise', coalesce(sum(amount_paise) filter (where kind = 'advance'), 0),
        'refundsPaise', coalesce(sum(amount_paise) filter (where kind = 'refund'), 0))
      from receipts
    ),
    'expenses', jsonb_build_object(
      'totalPaise', (select coalesce(sum(amount_paise), 0) from spent),
      'fromDrawerPaise', (select coalesce(sum(amount_paise), 0) from spent where shift_id is not null),
      'categories', coalesce((
        select jsonb_agg(jsonb_build_object('category', x.category, 'amountPaise', x.amount) order by x.amount desc)
        from (select category, sum(amount_paise) as amount from spent group by category) x
      ), '[]'::jsonb)
    ),
    'drawers', (
      select jsonb_build_object(
        'closed', count(*) filter (where closed_at is not null),
        'open', count(*) filter (where closed_at is null),
        'openingPaise', coalesce(sum(opening_cash_paise), 0),
        'expectedPaise', coalesce(sum(expected_cash_paise) filter (where closed_at is not null), 0),
        'countedPaise', coalesce(sum(counted_cash_paise) filter (where closed_at is not null), 0))
      from drawers
    ),
    'orderTypes', coalesce((
      select jsonb_agg(jsonb_build_object('type', x.order_type, 'bills', x.bills, 'salesPaise', x.sales)
                       order by x.sales desc)
      from (select order_type, count(*) as bills, sum(total_paise) as sales from paid group by order_type) x
    ), '[]'::jsonb),
    'variants', coalesce((
      select jsonb_agg(jsonb_build_object('item', x.name, 'variant', x.variant_name, 'qty', x.qty, 'netPaise', x.net)
                       order by x.name, x.qty desc)
      from (
        select name, variant_name, sum(qty) as qty, sum(net_paise) as net
        from net_lines where variant_name is not null
        group by name, variant_name
        limit 500
      ) x
    ), '[]'::jsonb),
    'counters', coalesce((
      select jsonb_agg(jsonb_build_object(
        'outlet', x.outlet, 'code', x.code, 'label', x.label, 'personal', x.kind = 'personal',
        'bills', x.bills, 'salesPaise', x.sales, 'voids', x.voids
      ) order by x.sales desc)
      from (
        select o.name as outlet, d.code, d.label, d.kind,
               count(*) filter (where b.status = 'paid') as bills,
               coalesce(sum(b.total_paise) filter (where b.status = 'paid'), 0) as sales,
               count(*) filter (where b.status = 'void') as voids
        from bills b
        join public.devices d on d.id = b.device_id
        join public.outlets o on o.id = b.outlet_id
        group by o.name, d.id, d.code, d.label, d.kind
      ) x
    ), '[]'::jsonb),
    -- Every change that took items off a ticket already sent to the kitchen, newest first.
    'kotChanges', coalesce((
      select jsonb_agg(x.doc order by x.at desc)
      from (
        select (c ->> 'at')::timestamptz as at, jsonb_build_object(
          'at', c ->> 'at', 'outlet', o.name, 'kot', k.kot_seq, 'deviceCode', k.device_code,
          'by', c -> 'by' ->> 'name', 'reason', c ->> 'reason', 'cancelled', k.cancelled,
          'billNumber', (select b.bill_number from public.orders b where b.id = k.order_id),
          'items', (select string_agg((r ->> 'qty') || ' × ' || (r ->> 'name'), ', ')
                    from jsonb_array_elements(coalesce(c -> 'removed', '[]')) r),
          'qty', (select coalesce(sum((r ->> 'qty')::numeric), 0)
                  from jsonb_array_elements(coalesce(c -> 'removed', '[]')) r)
        ) as doc
        from public.kots k
        join public.outlets o on o.id = k.outlet_id
        cross join lateral jsonb_array_elements(coalesce(k.changes, '[]')) c
        where k.org_id = p_org and k.business_date between p_from and p_to
          and (p_outlet is null or k.outlet_id = p_outlet)
        order by at desc
        limit 500
      ) x
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.report_extras from public, anon;
grant execute on function public.report_extras to authenticated;
