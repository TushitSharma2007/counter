-- Zomato and Swiggy orders, typed in at the counter: which platform, their order ID, what they keep,
-- and a check of what they paid the café against what they should have.
-- GST: on restaurant orders the platform collects and pays it (section 9(5) of the CGST Act), so
-- these bills carry no tax and are kept apart in the reports.

-- ---------------------------------------------------------------- what each platform keeps, per outlet
create table public.outlet_platforms (
  org_id uuid not null,
  outlet_id uuid not null,
  platform text not null check (platform in ('zomato', 'swiggy')),
  is_on boolean not null default true,
  -- Everything they take off an order: commission, the GST on it, payment fees. Null: not known yet.
  keep_bp int check (keep_bp between 0 and 7500),
  -- Their prices against the menu: 2000 = 20% above it.
  markup_bp int not null default 0 check (markup_bp between -5000 and 30000),
  -- Prices that don't follow the markup: "itemId" or "itemId|sizeId" to paise.
  prices jsonb not null default '{}' check (jsonb_typeof(prices) = 'object' and pg_column_size(prices) <= 65536),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (outlet_id, platform),
  foreign key (outlet_id, org_id) references public.outlets (id, org_id) on delete cascade
);
create index outlet_platforms_org_id_idx on public.outlet_platforms (org_id);
create index outlet_platforms_created_at_idx on public.outlet_platforms (created_at);

-- ---------------------------------------------------------------- what they paid
create table public.platform_payouts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  outlet_id uuid not null,
  platform text not null check (platform in ('zomato', 'swiggy')),
  -- The order days this payout covers, both included.
  from_date date not null,
  to_date date not null,
  received_paise bigint not null check (received_paise between 0 and 100000000000),
  reference text check (length(reference) <= 60),
  note text check (length(note) <= 200),
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now(),
  check (to_date >= from_date and to_date - from_date <= 92),
  foreign key (outlet_id, org_id) references public.outlets (id, org_id) on delete cascade
);
create index platform_payouts_org_id_idx on public.platform_payouts (org_id, to_date desc);
create index platform_payouts_outlet_idx on public.platform_payouts (outlet_id, platform, from_date);
create index platform_payouts_created_at_idx on public.platform_payouts (created_at);

-- An order is paid for once: two payouts can't cover the same day.
create function private.payout_days_once() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.outlet_id::text || new.platform, 0));
  if exists (
    select 1 from public.platform_payouts p
    where p.outlet_id = new.outlet_id and p.platform = new.platform and p.id <> new.id
      and p.from_date <= new.to_date and p.to_date >= new.from_date
  ) then
    raise exception 'Some of those days are already in another payout.' using errcode = '23P01';
  end if;
  return new;
end;
$$;
create trigger platform_payouts_days_once before insert or update on public.platform_payouts
  for each row execute function private.payout_days_once();

revoke all on public.outlet_platforms, public.platform_payouts from anon;
revoke all on public.outlet_platforms, public.platform_payouts from authenticated;
grant select, insert, update on public.outlet_platforms to authenticated;
grant select, insert, delete on public.platform_payouts to authenticated;
alter table public.outlet_platforms enable row level security;
alter table public.platform_payouts enable row level security;

create policy "staff read platforms at their outlets" on public.outlet_platforms
  for select to authenticated using (private.can_access_outlet(outlet_id));
create policy "owners add platforms" on public.outlet_platforms
  for insert to authenticated with check (private.has_org_role(org_id, '{owner}'));
create policy "owners edit platforms" on public.outlet_platforms
  for update to authenticated
  using (private.has_org_role(org_id, '{owner}')) with check (private.has_org_role(org_id, '{owner}'));

create policy "managers read payouts" on public.platform_payouts
  for select to authenticated
  using (private.has_org_role(org_id, '{owner,manager}') and private.can_access_outlet(outlet_id));
create policy "managers add payouts" on public.platform_payouts
  for insert to authenticated
  with check (private.has_org_role(org_id, '{owner,manager}') and private.can_access_outlet(outlet_id));
create policy "managers remove payouts" on public.platform_payouts
  for delete to authenticated
  using (private.has_org_role(org_id, '{owner,manager}') and private.can_access_outlet(outlet_id));

create trigger outlet_platforms_back_office_lock before insert or update or delete on public.outlet_platforms
  for each row execute function private.guard_back_office();
create trigger platform_payouts_back_office_lock before insert or update or delete on public.platform_payouts
  for each row execute function private.guard_back_office();

-- ---------------------------------------------------------------- the orders themselves
alter table public.orders
  add column channel text check (channel in ('zomato', 'swiggy')),
  add column channel_order_id text check (length(trim(channel_order_id)) between 1 and 40),
  -- What they kept when it was billed, so a new rate doesn't rewrite old months. Null: rate not set then.
  add column channel_fee_bp int check (channel_fee_bp between 0 and 7500),
  drop constraint orders_gst_scheme_check,
  -- 'platform': the platform pays the GST on it.
  add constraint orders_gst_scheme_check check (gst_scheme in ('regular', 'composition', 'platform'));
create index orders_channel_idx on public.orders (org_id, business_date) where channel is not null;

alter table public.running_orders
  add column channel text check (channel in ('zomato', 'swiggy')),
  add column channel_order_id text check (length(trim(channel_order_id)) between 1 and 40);

-- Changes one piece of a function in place; stops the migration if that piece isn't there once.
create function pg_temp.patch(fn regprocedure, old text, new text) returns void
language plpgsql as $$
declare
  def text := pg_get_functiondef(fn);
  n int := (length(def) - length(replace(def, old, ''))) / length(old);
begin
  if n <> 1 then
    raise exception 'patch of %: found % times: %', fn, n, old;
  end if;
  execute replace(def, old, new);
end;
$$;

do $do$
declare
  f regprocedure;
begin
  -- Saving a bill.
  f := 'public.upsert_order(jsonb, text)';
  perform pg_temp.patch(f, 'bill_discount, table_label, customer_name, replaces_order_id',
    'bill_discount, table_label, customer_name, replaces_order_id, channel, channel_order_id, channel_fee_bp');
  perform pg_temp.patch(f, $$nullif(trim(coalesce(p ->> 'table', '')), ''), left(v_name, 80), v_replaces.id$$,
    $$nullif(trim(coalesce(p ->> 'table', '')), ''), left(v_name, 80), v_replaces.id, p ->> 'channel',
    left(nullif(trim(coalesce(p ->> 'channelOrderId', '')), ''), 40),
    (select s.keep_bp from public.outlet_platforms s
     where s.outlet_id = v_device.outlet_id and s.platform = p ->> 'channel')$$);
  -- A platform's own offer isn't a cashier giving money away.
  perform pg_temp.patch(f, 'if v_discount * 10000 > v_item_total * 1000 then',
    $$if v_discount * 10000 > v_item_total * 1000 and p ->> 'channel' is null then$$);

  f := 'public.change_payments(jsonb, text)';
  perform pg_temp.patch(f, 'if jsonb_array_length(coalesce(p -> ''payments'', ''[]'')) = 0 then',
    $$if v_order.channel is not null then
    raise exception 'That order was paid on the platform, not at the counter.' using errcode = '22023';
  end if;
  if jsonb_array_length(coalesce(p -> 'payments', '[]')) = 0 then$$);

  -- Running orders and the kitchen.
  f := 'public.save_running_order(jsonb, text)';
  perform pg_temp.patch(f, 'scheduled_for, note, draft', 'scheduled_for, note, draft, channel, channel_order_id');
  perform pg_temp.patch(f, $$nullif(trim(v_order ->> 'note'), ''), p -> 'cart'$$,
    $$nullif(trim(v_order ->> 'note'), ''), p -> 'cart', v_order ->> 'channel',
      left(nullif(trim(v_order ->> 'channelOrderId'), ''), 40)$$);
  perform pg_temp.patch(f, $$draft = p -> 'cart',$$,
    $$draft = p -> 'cart',
      channel = v_order ->> 'channel',
      channel_order_id = left(nullif(trim(v_order ->> 'channelOrderId'), ''), 40),$$);
  perform pg_temp.patch('public.outlet_live(uuid, uuid, text)', $$'draft', r.draft,$$,
    $$'draft', r.draft, 'channel', r.channel, 'channelOrderId', r.channel_order_id,$$);

  -- Totals by payment mode.
  perform pg_temp.patch('public.sales_summary(uuid, date, uuid)',
    $$'card', coalesce(sum(p.amount_paise) filter (where p.mode = 'card'), 0)$$,
    $$'card', coalesce(sum(p.amount_paise) filter (where p.mode = 'card'), 0),
        'online', coalesce(sum(p.amount_paise) filter (where p.mode::text = 'online'), 0)$$);
  perform pg_temp.patch('public.daily_summary(uuid, date)',
    $$'advance', coalesce(sum(p.amount_paise) filter (where p.mode::text = 'advance'), 0))$$,
    $$'advance', coalesce(sum(p.amount_paise) filter (where p.mode::text = 'advance'), 0),
          'online', coalesce(sum(p.amount_paise) filter (where p.mode::text = 'online'), 0))$$);

  f := 'public.report_extras(uuid, date, date, uuid)';
  perform pg_temp.patch(f, $$'advance', coalesce(sum(pay.amount_paise) filter (where pay.mode::text = 'advance'), 0))$$,
    $$'advance', coalesce(sum(pay.amount_paise) filter (where pay.mode::text = 'advance'), 0),
        'online', coalesce(sum(pay.amount_paise) filter (where pay.mode::text = 'online'), 0))$$);
  perform pg_temp.patch(f, 'from (select order_type, count(*) as bills, sum(total_paise) as sales from paid group by order_type) x',
    'from (select order_type, channel, count(*) as bills, sum(total_paise) as sales from paid group by order_type, channel) x');
  perform pg_temp.patch(f, $$jsonb_build_object('type', x.order_type, 'bills'$$,
    $$jsonb_build_object('type', x.order_type, 'channel', x.channel, 'bills'$$);

  f := 'public.sales_report(uuid, date, date, uuid)';
  perform pg_temp.patch(f, $$'roundOffPaise', coalesce(sum(round_off_paise), 0),$$,
    $$'roundOffPaise', coalesce(sum(round_off_paise), 0),
        'platformSalesPaise', coalesce(sum(total_paise) filter (where gst_scheme = 'platform'), 0),$$);
  perform pg_temp.patch(f, $$'card', coalesce(sum(pay.amount_paise) filter (where pay.mode = 'card'), 0)$$,
    $$'card', coalesce(sum(pay.amount_paise) filter (where pay.mode = 'card'), 0),
        'online', coalesce(sum(pay.amount_paise) filter (where pay.mode::text = 'online'), 0)$$);
  perform pg_temp.patch(f, $$sum(amount_paise) filter (where mode = 'card') as card$$,
    $$sum(amount_paise) filter (where mode = 'card') as card,
                 sum(amount_paise) filter (where mode::text = 'online') as onl$$);
  perform pg_temp.patch(f, $$'cardPaise', coalesce(sum(pm.card), 0)$$,
    $$'cardPaise', coalesce(sum(pm.card), 0),
          'onlinePaise', coalesce(sum(pm.onl), 0)$$);

  f := 'public.outlet_sheet_export(uuid)';
  perform pg_temp.patch(f, $$sum(p.amount_paise) filter (where p.mode::text = 'advance') as adv$$,
    $$sum(p.amount_paise) filter (where p.mode::text = 'advance') as adv,
                 sum(p.amount_paise) filter (where p.mode::text = 'online') as onl$$);
  perform pg_temp.patch(f, $$'duePaise', coalesce(pm.due, 0),$$,
    $$'onlinePaise', coalesce(pm.onl, 0), 'duePaise', coalesce(pm.due, 0),$$);

  -- Profit: what the platforms keep is a cost of selling there.
  f := 'public.profit_and_loss(uuid, date, date, uuid)';
  perform pg_temp.patch(f, 'sales as (',
    $$fees as (
    select coalesce(sum(round(x.total_paise * coalesce(x.channel_fee_bp, s.keep_bp, 0) / 10000.0)), 0)::bigint as kept
    from paid x
    left join public.outlet_platforms s on s.outlet_id = x.outlet_id and s.platform = x.channel
    where x.channel is not null
  ),
  sales as ($$);
  perform pg_temp.patch(f, 'from sales, costs, waste, totals', 'from sales, costs, waste, fees, totals');
  perform pg_temp.patch(f, $$'expensesPaise', totals.expenses,$$,
    $$'platformFeesPaise', fees.kept,
    'expensesPaise', totals.expenses,$$);
  perform pg_temp.patch(f, 'sales.gross - sales.gst - costs.cogs - waste.wastage - totals.expenses',
    'sales.gross - sales.gst - costs.cogs - waste.wastage - fees.kept - totals.expenses');
end;
$do$;

-- The day close: shown beside cash, UPI and card, and expected in none of them.
create or replace view public.shift_summaries with (security_invoker = true) as
select
  s.id, s.org_id, s.outlet_id, s.device_id, d.code as device_code, d.label as device_label,
  s.business_date, s.opened_at, s.opened_by_name, s.opening_cash_paise,
  s.closed_at, s.closed_by_name, s.counted_cash_paise, s.note,
  coalesce(o.bills, 0)::int as bills,
  coalesce(o.sales_paise, 0)::bigint as sales_paise,
  coalesce(o.voids, 0)::int as voids,
  coalesce(o.void_paise, 0)::bigint as void_paise,
  coalesce(pm.cash_paise, 0)::bigint as cash_sales_paise,
  coalesce(pm.upi_paise, 0)::bigint as upi_sales_paise,
  coalesce(pm.card_paise, 0)::bigint as card_sales_paise,
  coalesce(cm.cash_in_paise, 0)::bigint as cash_in_paise,
  coalesce(cm.cash_out_paise, 0)::bigint as cash_out_paise,
  (s.opening_cash_paise + coalesce(pm.cash_paise, 0) + coalesce(cm.cash_in_paise, 0)
    - coalesce(cm.cash_out_paise, 0) + coalesce(rc.cash_net_paise, 0))::bigint as expected_cash_paise,
  (s.counted_cash_paise - (s.opening_cash_paise + coalesce(pm.cash_paise, 0)
    + coalesce(cm.cash_in_paise, 0) - coalesce(cm.cash_out_paise, 0)
    + coalesce(rc.cash_net_paise, 0)))::bigint as difference_paise,
  coalesce(pm.due_paise, 0)::bigint as due_sales_paise,
  coalesce(pm.advance_paise, 0)::bigint as advance_used_paise,
  coalesce(rc.dues_received_paise, 0)::bigint as dues_received_paise,
  coalesce(rc.advances_received_paise, 0)::bigint as advances_received_paise,
  coalesce(rc.refunds_paise, 0)::bigint as refunds_paise,
  coalesce(rc.cash_net_paise, 0)::bigint as receipts_cash_paise,
  coalesce(rc.upi_paise, 0)::bigint as receipts_upi_paise,
  coalesce(rc.card_paise, 0)::bigint as receipts_card_paise,
  s.opening_count, s.closing_count, s.counted_upi_paise, s.counted_card_paise,
  (coalesce(pm.upi_paise, 0) + coalesce(rc.upi_paise, 0))::bigint as expected_upi_paise,
  (coalesce(pm.card_paise, 0) + coalesce(rc.card_paise, 0))::bigint as expected_card_paise,
  coalesce(cm.top_up_paise, 0)::bigint as top_up_paise,
  coalesce(cm.withdrawal_paise, 0)::bigint as withdrawal_paise,
  coalesce(cm.expense_paise, 0)::bigint as drawer_expense_paise,
  coalesce(pm.online_paise, 0)::bigint as online_sales_paise
from public.shifts s
join public.devices d on d.id = s.device_id
left join lateral (
  select count(*) filter (where ord.status = 'paid') as bills,
         sum(ord.total_paise) filter (where ord.status = 'paid') as sales_paise,
         count(*) filter (where ord.status = 'void') as voids,
         sum(ord.total_paise) filter (where ord.status = 'void') as void_paise
  from public.orders ord where ord.shift_id = s.id
) o on true
left join lateral (
  select sum(pay.amount_paise) filter (where pay.mode::text = 'cash') as cash_paise,
         sum(pay.amount_paise) filter (where pay.mode::text = 'upi') as upi_paise,
         sum(pay.amount_paise) filter (where pay.mode::text = 'card') as card_paise,
         sum(pay.amount_paise) filter (where pay.mode::text = 'due') as due_paise,
         sum(pay.amount_paise) filter (where pay.mode::text = 'advance') as advance_paise,
         sum(pay.amount_paise) filter (where pay.mode::text = 'online') as online_paise
  from public.payments pay join public.orders ord on ord.id = pay.order_id
  where ord.shift_id = s.id and ord.status = 'paid'
) pm on true
left join lateral (
  select sum(mv.amount_paise) filter (where mv.kind = 'in') as cash_in_paise,
         sum(mv.amount_paise) filter (where mv.kind = 'out') as cash_out_paise,
         sum(mv.amount_paise) filter (where mv.purpose = 'top_up') as top_up_paise,
         sum(mv.amount_paise) filter (where mv.purpose = 'withdrawal') as withdrawal_paise,
         sum(mv.amount_paise) filter (where mv.purpose = 'expense') as expense_paise
  from public.cash_movements mv where mv.shift_id = s.id
) cm on true
left join lateral (
  select sum(r.amount_paise) filter (where r.kind = 'due') as dues_received_paise,
         sum(r.amount_paise) filter (where r.kind = 'advance') as advances_received_paise,
         sum(r.amount_paise) filter (where r.kind = 'refund') as refunds_paise,
         sum(case when r.kind = 'refund' then -r.amount_paise else r.amount_paise end)
           filter (where r.mode = 'cash') as cash_net_paise,
         sum(case when r.kind = 'refund' then -r.amount_paise else r.amount_paise end)
           filter (where r.mode = 'upi') as upi_paise,
         sum(case when r.kind = 'refund' then -r.amount_paise else r.amount_paise end)
           filter (where r.mode = 'card') as card_paise
  from public.customer_receipts r where r.shift_id = s.id
) rc on true;

-- ---------------------------------------------------------------- what they owe, and what they paid
-- Runs as the person asking, so row level security decides what they see.
create function public.platform_report(p_org uuid, p_from date, p_to date, p_outlet uuid default null)
returns jsonb
language sql stable set search_path = '' as $$
  with sold as (
    select o.channel as platform, o.outlet_id, o.business_date, o.total_paise, o.discount_paise,
           o.channel_fee_bp is null and s.keep_bp is null as no_rate,
           round(o.total_paise * coalesce(o.channel_fee_bp, s.keep_bp, 0) / 10000.0)::bigint as fee_paise
    from public.orders o
    left join public.outlet_platforms s on s.outlet_id = o.outlet_id and s.platform = o.channel
    where o.org_id = p_org and o.channel is not null and o.status = 'paid'
      and (p_outlet is null or o.outlet_id = p_outlet)
      -- Far enough back for any payout that touches these days, and for what is still to come.
      and o.business_date >= least(p_from, current_date) - 185
  ),
  payouts as (
    select p.* from public.platform_payouts p
    where p.org_id = p_org and (p_outlet is null or p.outlet_id = p_outlet)
  )
  select jsonb_build_object(
    'platforms', coalesce((
      select jsonb_agg(jsonb_build_object(
        'platform', x.platform, 'orders', x.orders, 'salesPaise', x.sales, 'discountPaise', x.disc,
        'feePaise', x.fee, 'noRate', x.no_rate) order by x.platform desc)
      from (
        select platform, count(*) as orders, sum(total_paise) as sales, sum(discount_paise) as disc,
               sum(fee_paise) as fee, count(*) filter (where no_rate) as no_rate
        from sold where business_date between p_from and p_to group by platform
      ) x
    ), '[]'::jsonb),
    'payouts', coalesce((
      select jsonb_agg(x.doc order by x.to_date desc, x.created_at desc)
      from (
        select p.to_date, p.created_at, jsonb_build_object(
          'id', p.id, 'platform', p.platform, 'outletId', p.outlet_id, 'outlet', t.name,
          'from', p.from_date, 'to', p.to_date, 'receivedPaise', p.received_paise,
          'reference', p.reference, 'note', p.note,
          'orders', coalesce(s.orders, 0), 'salesPaise', coalesce(s.sales, 0),
          'expectedPaise', coalesce(s.expected, 0), 'noRate', coalesce(s.no_rate, 0)) as doc
        from payouts p
        join public.outlets t on t.id = p.outlet_id
        left join lateral (
          select count(*) as orders, sum(total_paise) as sales, sum(total_paise - fee_paise) as expected,
                 count(*) filter (where no_rate) as no_rate
          from sold where sold.outlet_id = p.outlet_id and sold.platform = p.platform
            and sold.business_date between p.from_date and p.to_date
        ) s on true
        where p.from_date <= p_to and p.to_date >= p_from
        order by p.to_date desc
        limit 200
      ) x
    ), '[]'::jsonb),
    -- Orders no payout covers yet, whatever days are being looked at.
    'waiting', coalesce((
      select jsonb_agg(jsonb_build_object(
        'platform', x.platform, 'outletId', x.outlet_id, 'outlet', x.name, 'orders', x.orders,
        'salesPaise', x.sales, 'expectedPaise', x.expected, 'noRate', x.no_rate, 'since', x.since)
        order by x.name, x.platform desc)
      from (
        select s.platform, s.outlet_id, t.name, count(*) as orders, sum(s.total_paise) as sales,
               sum(s.total_paise - s.fee_paise) as expected, count(*) filter (where s.no_rate) as no_rate,
               min(s.business_date) as since
        from sold s join public.outlets t on t.id = s.outlet_id
        where s.business_date >= current_date - 185 and not exists (
          select 1 from payouts p
          where p.outlet_id = s.outlet_id and p.platform = s.platform
            and s.business_date between p.from_date and p.to_date
        )
        group by s.platform, s.outlet_id, t.name
      ) x
    ), '[]'::jsonb)
  );
$$;
revoke all on function public.platform_report(uuid, date, date, uuid) from public, anon;
grant execute on function public.platform_report(uuid, date, date, uuid) to authenticated;
