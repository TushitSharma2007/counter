-- Reports (CLAUDE.md §5 item 9): one RPC adds up a date range for the back office. Sales by
-- day, item, category, staff and hour; payment modes; GST by rate; discounts and voids.
--
-- security invoker: the reader's own row level security decides which outlets count.
-- Item and category figures are net of discounts: a line's own discount, plus its share of the
-- bill discount in proportion to the line's value (as the device works it out).

create or replace function public.sales_report(p_org uuid, p_from date, p_to date, p_outlet uuid default null)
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
    select i.*, p.business_date, p.billed_by_name,
           i.line_total_paise - i.discount_paise as after_own,
           -- The bill discount (total discount minus line discounts), shared by value.
           p.discount_paise - sum(i.discount_paise) over (partition by i.order_id) as bill_disc,
           sum(i.line_total_paise - i.discount_paise) over (partition by i.order_id) as order_net,
           p.gst_scheme, p.prices_include_tax
    from public.order_items i join paid p on p.id = i.order_id
  ),
  net_lines as (
    select l.*,
           l.after_own - case when l.order_net > 0
             then round(l.bill_disc::numeric * l.after_own / l.order_net)::bigint else 0 end as net_paise
    from lines l
  )
  select jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'summary', (
      select jsonb_build_object(
        'bills', count(*),
        'salesPaise', coalesce(sum(total_paise), 0),
        'itemTotalPaise', coalesce(sum(item_total_paise), 0),
        'discountPaise', coalesce(sum(discount_paise), 0),
        'taxablePaise', coalesce(sum(taxable_paise), 0),
        'cgstPaise', coalesce(sum(cgst_paise), 0),
        'sgstPaise', coalesce(sum(sgst_paise), 0),
        'roundOffPaise', coalesce(sum(round_off_paise), 0),
        'voids', (select count(*) from bills where status = 'void'),
        'voidPaise', (select coalesce(sum(total_paise), 0) from bills where status = 'void'),
        'discountedBills', count(*) filter (where discount_paise > 0)
      ) from paid
    ),
    'payments', (
      select jsonb_build_object(
        'cash', coalesce(sum(pay.amount_paise) filter (where pay.mode = 'cash'), 0),
        'upi', coalesce(sum(pay.amount_paise) filter (where pay.mode = 'upi'), 0),
        'card', coalesce(sum(pay.amount_paise) filter (where pay.mode = 'card'), 0)
      )
      from public.payments pay join paid on paid.id = pay.order_id
    ),
    'days', coalesce((
      select jsonb_agg(d order by d ->> 'day')
      from (
        select jsonb_build_object(
          'day', paid.business_date,
          'bills', count(*),
          'salesPaise', sum(paid.total_paise),
          'discountPaise', sum(paid.discount_paise),
          'taxPaise', sum(paid.cgst_paise + paid.sgst_paise),
          'cashPaise', coalesce(sum(pm.cash), 0),
          'upiPaise', coalesce(sum(pm.upi), 0),
          'cardPaise', coalesce(sum(pm.card), 0)
        ) as d
        from paid
        left join lateral (
          select sum(amount_paise) filter (where mode = 'cash') as cash,
                 sum(amount_paise) filter (where mode = 'upi') as upi,
                 sum(amount_paise) filter (where mode = 'card') as card
          from public.payments where order_id = paid.id
        ) pm on true
        group by paid.business_date
      ) days
    ), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', x.name, 'category', x.category, 'qty', x.qty, 'grossPaise', x.gross,
        'discountPaise', x.gross - x.net, 'netPaise', x.net
      ) order by x.net desc, x.name)
      from (
        select nl.name, coalesce(c.name, 'Removed items') as category, sum(nl.qty) as qty,
               sum(nl.line_total_paise) as gross, sum(nl.net_paise) as net
        from net_lines nl
        left join public.items it on it.id = nl.item_id
        left join public.categories c on c.id = it.category_id
        group by nl.name, c.name
        order by net desc
        limit 300
      ) x
    ), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', x.category, 'qty', x.qty, 'grossPaise', x.gross, 'netPaise', x.net
      ) order by x.net desc)
      from (
        select coalesce(c.name, 'Removed items') as category, sum(nl.qty) as qty,
               sum(nl.line_total_paise) as gross, sum(nl.net_paise) as net
        from net_lines nl
        left join public.items it on it.id = nl.item_id
        left join public.categories c on c.id = it.category_id
        group by c.name
      ) x
    ), '[]'::jsonb),
    'staff', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', x.name, 'bills', x.bills, 'salesPaise', x.sales, 'discountPaise', x.disc, 'voids', x.voids
      ) order by x.sales desc)
      from (
        select b.billed_by_name as name,
               count(*) filter (where b.status = 'paid') as bills,
               coalesce(sum(b.total_paise) filter (where b.status = 'paid'), 0) as sales,
               coalesce(sum(b.discount_paise) filter (where b.status = 'paid'), 0) as disc,
               count(*) filter (where b.status = 'void') as voids
        from bills b group by b.billed_by_name
      ) x
    ), '[]'::jsonb),
    'hours', coalesce((
      select jsonb_agg(jsonb_build_object('hour', x.hour, 'bills', x.bills, 'salesPaise', x.sales) order by x.hour)
      from (
        select extract(hour from created_at at time zone 'Asia/Kolkata')::int as hour,
               count(*) as bills, sum(total_paise) as sales
        from paid group by 1
      ) x
    ), '[]'::jsonb),
    'outlets', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', x.name, 'code', x.code, 'bills', x.bills, 'salesPaise', x.sales,
        'discountPaise', x.disc, 'taxPaise', x.tax
      ) order by x.sales desc)
      from (
        select o.name, o.code, count(p.id) as bills, coalesce(sum(p.total_paise), 0) as sales,
               coalesce(sum(p.discount_paise), 0) as disc,
               coalesce(sum(p.cgst_paise + p.sgst_paise), 0) as tax
        from public.outlets o left join paid p on p.outlet_id = o.id
        where o.org_id = p_org and (p_outlet is null or o.id = p_outlet)
        group by o.id, o.name, o.code
      ) x
    ), '[]'::jsonb),
    -- GST by rate, from the lines (tax included in or added to each line's net amount).
    -- Bill totals in 'summary' are the exact figures; this splits them by rate.
    'gst', coalesce((
      select jsonb_agg(jsonb_build_object(
        'rateBp', x.rate, 'taxablePaise', x.taxable, 'cgstPaise', x.tax - x.tax / 2, 'sgstPaise', x.tax / 2
      ) order by x.rate)
      from (
        select nl.tax_rate_bp as rate,
               sum(case when nl.prices_include_tax
                        then round(nl.net_paise * 10000.0 / (10000 + nl.tax_rate_bp))::bigint
                        else nl.net_paise end)::bigint as taxable,
               sum(case when nl.prices_include_tax
                        then nl.net_paise - round(nl.net_paise * 10000.0 / (10000 + nl.tax_rate_bp))::bigint
                        else round(nl.net_paise * nl.tax_rate_bp / 10000.0)::bigint end)::bigint as tax
        from net_lines nl
        where nl.gst_scheme = 'regular'
        group by nl.tax_rate_bp
      ) x
    ), '[]'::jsonb),
    'discounts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'billNumber', d.bill_number, 'day', d.business_date, 'at', d.created_at,
        'billedBy', d.billed_by_name, 'itemTotalPaise', d.item_total_paise,
        'discountPaise', d.discount_paise, 'reason', d.discount_reason,
        'approvedBy', pr.full_name
      ) order by d.created_at desc)
      from (select * from paid where discount_paise > 0 order by created_at desc limit 500) d
      left join public.memberships m on m.id = d.discount_approved_by
      left join public.profiles pr on pr.id = m.user_id
    ), '[]'::jsonb),
    'voids', coalesce((
      select jsonb_agg(jsonb_build_object(
        'billNumber', v.bill_number, 'day', v.business_date, 'at', v.voided_at,
        'billedBy', v.billed_by_name, 'totalPaise', v.total_paise, 'reason', v.void_reason,
        'approvedBy', pr.full_name
      ) order by v.voided_at desc)
      from (select * from bills where status = 'void' order by voided_at desc limit 500) v
      left join public.memberships m on m.id = v.voided_by
      left join public.profiles pr on pr.id = m.user_id
    ), '[]'::jsonb)
  );
$$;

grant execute on function public.sales_report to authenticated;

create index if not exists order_items_order_id_item_idx on public.order_items (order_id, item_id);
