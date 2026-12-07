-- Dues, advance orders and replaced bills (docs/PARITY_PLAN.md §1, §3, §4). Reverses the
-- "no khata" decision of 10 Nov 2026 at the owner's request (7 Dec 2026).
--
-- * A bill can be paid partly or wholly "on due": a payment of mode 'due' on a customer's phone.
-- * Money taken from a customer that isn't on a bill that day is a receipt: a due paid back, or an
--   advance for an order to be made later (an advance order is a running order with a date). A
--   refund gives an advance back. Receipts are made on the device (UUIDv7, offline) and, when taken
--   in cash, belong to that drawer: they move its expected cash.
-- * An advance comes off the order's bill as a payment of mode 'advance'.
-- * A paid bill is never rewritten (its GST serial is final): to change items it is voided and
--   billed again under a new number that points at it (replaces_order_id).

alter type public.payment_mode add value if not exists 'advance';

alter table public.orders
  add column customer_name text check (length(trim(customer_name)) between 1 and 80),
  add column replaces_order_id uuid;
create index orders_replaces_order_id_idx on public.orders (replaces_order_id)
  where replaces_order_id is not null;

alter table public.running_orders
  add column customer_name text check (length(trim(customer_name)) between 1 and 80),
  add column scheduled_for timestamptz,
  add column note text check (length(note) <= 200),
  -- The bill as it stands on the counter (items not sent yet, discounts), so any counter can pick
  -- up an order that isn't (all) in the kitchen: a saved bill, or an advance order.
  add column draft jsonb check (draft is null or pg_column_size(draft) <= 32768);

create table public.customer_receipts (
  -- UUIDv7 made on the device.
  id uuid primary key,
  org_id uuid not null,
  outlet_id uuid not null,
  device_id uuid not null,
  -- The counter tablet's drawer it went into; none on an owner's phone.
  shift_id uuid,
  business_date date not null,
  kind text not null check (kind in ('due', 'advance', 'refund')),
  customer_phone text not null check (customer_phone ~ '^[6-9]\d{9}$'),
  -- Advance and refund: the (running) order, which becomes the bill.
  order_id uuid,
  mode text not null check (mode in ('cash', 'upi', 'card')),
  amount_paise bigint not null check (amount_paise > 0 and amount_paise <= 100000000),
  note text check (length(note) <= 200),
  by_membership uuid references public.memberships (id) on delete set null,
  by_name text not null check (length(trim(by_name)) between 1 and 120),
  created_at timestamptz not null,
  synced_at timestamptz not null default now(),
  foreign key (outlet_id, org_id) references public.outlets (id, org_id),
  foreign key (device_id, org_id) references public.devices (id, org_id),
  check (kind = 'due' or order_id is not null)
);

create index customer_receipts_org_id_idx on public.customer_receipts (org_id);
create index customer_receipts_outlet_day_idx on public.customer_receipts (outlet_id, business_date);
create index customer_receipts_created_at_idx on public.customer_receipts (created_at);
create index customer_receipts_phone_idx on public.customer_receipts (org_id, customer_phone);
create index customer_receipts_order_id_idx on public.customer_receipts (order_id) where order_id is not null;
create index customer_receipts_shift_id_idx on public.customer_receipts (shift_id) where shift_id is not null;
create index payments_due_idx on public.payments (org_id) where mode = 'due';

revoke all on public.customer_receipts from anon;
revoke insert, update, delete on public.customer_receipts from authenticated;
alter table public.customer_receipts enable row level security;
create policy "staff read receipts at their outlets" on public.customer_receipts
  for select to authenticated using (private.can_access_outlet(outlet_id));

-- ---------------------------------------------------------------------------------------------
-- record_receipt: p { id, deviceId, shiftId?, businessDate, kind, customerPhone, orderId?, mode,
-- amountPaise, note?, by: { membershipId, name }, at }. Idempotent, so the outbox can resend.
-- ---------------------------------------------------------------------------------------------
create function public.record_receipt(p jsonb, p_secret text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_device public.devices := private.authorised_device((p ->> 'deviceId')::uuid, p_secret);
  v_existing public.customer_receipts;
  v_shift uuid := (p ->> 'shiftId')::uuid;
  v_order_outlet uuid;
begin
  select * into v_existing from public.customer_receipts where id = (p ->> 'id')::uuid;
  if v_existing.id is not null then
    if v_existing.device_id <> v_device.id then
      raise exception 'Receipt id belongs to another device.' using errcode = '23505';
    end if;
    return jsonb_build_object('id', v_existing.id, 'status', 'already_saved');
  end if;

  if v_shift is not null and not exists (
    select 1 from public.shifts where id = v_shift and device_id = v_device.id
  ) then
    raise exception 'That drawer isn''t this device''s.' using errcode = '22023';
  end if;

  if p ->> 'orderId' is not null then
    select outlet_id into v_order_outlet from public.running_orders where id = (p ->> 'orderId')::uuid;
    if v_order_outlet is null then
      select outlet_id into v_order_outlet from public.orders where id = (p ->> 'orderId')::uuid;
    end if;
    if v_order_outlet is not null and v_order_outlet <> v_device.outlet_id then
      raise exception 'That order is from another outlet.' using errcode = '22023';
    end if;
  end if;

  insert into public.customer_receipts (
    id, org_id, outlet_id, device_id, shift_id, business_date, kind, customer_phone, order_id,
    mode, amount_paise, note, by_membership, by_name, created_at
  ) values (
    (p ->> 'id')::uuid, v_device.org_id, v_device.outlet_id, v_device.id, v_shift,
    (p ->> 'businessDate')::date, p ->> 'kind', p ->> 'customerPhone', (p ->> 'orderId')::uuid,
    p ->> 'mode', (p ->> 'amountPaise')::bigint, nullif(trim(coalesce(p ->> 'note', '')), ''),
    private.member_of(v_device.org_id, p -> 'by' ->> 'membershipId'), p -> 'by' ->> 'name',
    (p ->> 'at')::timestamptz
  );

  if p ->> 'kind' = 'refund' then
    insert into public.audit_log (org_id, outlet_id, actor_membership_id, action, entity, entity_id, details)
    values (v_device.org_id, v_device.outlet_id, private.member_of(v_device.org_id, p -> 'by' ->> 'membershipId'),
            'order.advance_refund', 'running_order', (p ->> 'orderId')::uuid,
            jsonb_build_object('amountPaise', (p ->> 'amountPaise')::bigint, 'mode', p ->> 'mode',
                               'phone', p ->> 'customerPhone', 'note', p ->> 'note', 'by', p -> 'by' ->> 'name'));
  end if;

  update public.devices set last_seen_at = now() where id = v_device.id;
  return jsonb_build_object('id', (p ->> 'id')::uuid, 'status', 'saved');
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Dues. A customer's balance = their bills' 'due' payments − dues paid back, across the business.
-- ---------------------------------------------------------------------------------------------

-- At the counter: one number's balance and its last entries. Any member of the business may ask
-- (like customer_lookup); the list of everyone who owes is for owners and managers.
create function public.customer_due(p_org uuid, p_phone text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_given bigint;
  v_back bigint;
begin
  if not private.is_org_member(p_org) then
    raise exception 'Not a member of this business.' using errcode = '42501';
  end if;
  if p_phone !~ '^[6-9][0-9]{9}$' then
    return null;
  end if;
  select coalesce(sum(pay.amount_paise), 0) into v_given
  from public.payments pay join public.orders o on o.id = pay.order_id
  where o.org_id = p_org and o.customer_phone = p_phone and o.status = 'paid' and pay.mode::text = 'due';
  select coalesce(sum(amount_paise), 0) into v_back
  from public.customer_receipts where org_id = p_org and customer_phone = p_phone and kind = 'due';

  return jsonb_build_object(
    'phone', p_phone,
    'name', (select name from public.customers where org_id = p_org and phone = p_phone),
    'givenPaise', v_given,
    'paidBackPaise', v_back,
    'balancePaise', v_given - v_back,
    'entries', coalesce((
      select jsonb_agg(e order by e ->> 'at' desc)
      from (
        select jsonb_build_object('kind', 'bill', 'at', o.created_at, 'billNumber', o.bill_number,
                                  'amountPaise', pay.amount_paise, 'mode', 'due') as e
        from public.payments pay join public.orders o on o.id = pay.order_id
        where o.org_id = p_org and o.customer_phone = p_phone and o.status = 'paid' and pay.mode::text = 'due'
        union all
        select jsonb_build_object('kind', 'paid', 'at', c.created_at, 'billNumber', null,
                                  'amountPaise', c.amount_paise, 'mode', c.mode)
        from public.customer_receipts c
        where c.org_id = p_org and c.customer_phone = p_phone and c.kind = 'due'
        order by 1 desc
        limit 30
      ) x
    ), '[]')
  );
end;
$$;

-- Everyone who owes (or has paid more back than they owed). Owners see the whole business;
-- managers the bills and receipts at their outlets (row level security, security invoker).
create function public.due_list(p_org uuid, p_search text default null, p_limit int default 100, p_offset int default 0)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not private.has_org_role(p_org, '{owner,manager}') then
    raise exception 'Only owners and managers see dues.' using errcode = '42501';
  end if;
  return (
    with given as (
      select o.customer_phone as phone, sum(pay.amount_paise)::bigint as given,
             max(o.created_at) as last_bill
      from public.payments pay join public.orders o on o.id = pay.order_id
      where o.org_id = p_org and o.status = 'paid' and pay.mode::text = 'due' and o.customer_phone is not null
      group by o.customer_phone
    ),
    back as (
      select customer_phone as phone, sum(amount_paise)::bigint as back, max(created_at) as last_paid
      from public.customer_receipts where org_id = p_org and kind = 'due'
      group by customer_phone
    ),
    rows as (
      select coalesce(g.phone, b.phone) as phone, coalesce(g.given, 0) as given,
             coalesce(b.back, 0) as back, coalesce(g.given, 0) - coalesce(b.back, 0) as balance,
             g.last_bill, b.last_paid, c.name
      from given g full join back b on b.phone = g.phone
      left join public.customers c on c.org_id = p_org and c.phone = coalesce(g.phone, b.phone)
    ),
    found as (
      select * from rows
      where balance <> 0
        and (p_search is null or p_search = ''
             or (regexp_replace(p_search, '\D', '', 'g') <> ''
                 and phone like '%' || regexp_replace(p_search, '\D', '', 'g') || '%')
             or name ilike '%' || p_search || '%')
    )
    select jsonb_build_object(
      'total', (select count(*) from found),
      'outstandingPaise', (select coalesce(sum(balance) filter (where balance > 0), 0) from found),
      'customers', coalesce((
        select jsonb_agg(jsonb_build_object(
          'phone', f.phone, 'name', f.name, 'givenPaise', f.given, 'paidBackPaise', f.back,
          'balancePaise', f.balance, 'lastBill', f.last_bill, 'lastPaid', f.last_paid
        ) order by f.balance desc)
        from (select * from found order by balance desc
              limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0)) f
      ), '[]')
    )
  );
end;
$$;

revoke all on function public.record_receipt, public.customer_due, public.due_list from public;
grant execute on function public.record_receipt to anon, authenticated;
grant execute on function public.customer_due, public.due_list to authenticated;

-- ---------------------------------------------------------------------------------------------
-- The log book counts receipts: cash ones go into the drawer's expected cash. Columns are only
-- added at the end, so readers of the old columns are unaffected.
-- ---------------------------------------------------------------------------------------------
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
  coalesce(rc.card_paise, 0)::bigint as receipts_card_paise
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
         sum(pay.amount_paise) filter (where pay.mode::text = 'advance') as advance_paise
  from public.payments pay join public.orders ord on ord.id = pay.order_id
  where ord.shift_id = s.id and ord.status = 'paid'
) pm on true
left join lateral (
  select sum(mv.amount_paise) filter (where mv.kind = 'in') as cash_in_paise,
         sum(mv.amount_paise) filter (where mv.kind = 'out') as cash_out_paise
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

-- ---------------------------------------------------------------------------------------------
-- Functions brought up to date: bills carry the customer's name and what they replace, and check
-- dues and advances; running orders carry a name, a date (advance orders) and a note; the live
-- view shows advances taken.
-- ---------------------------------------------------------------------------------------------

create or replace function public.upsert_order(p jsonb, p_secret text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_device public.devices := private.authorised_device((p ->> 'deviceId')::uuid, p_secret);
  v_outlet public.outlets;
  v_existing public.orders;
  v_billed_by uuid := (p -> 'billedBy' ->> 'membershipId')::uuid;
  v_approver public.memberships;
  v_biller_role public.app_role;
  v_line jsonb;
  v_payment jsonb;
  v_sum bigint := 0;
  v_paid bigint := 0;
  v_i int := 0;
  v_expected text;
  v_discount bigint := coalesce((p -> 'totals' ->> 'discountPaise')::bigint, 0);
  v_item_total bigint := (p -> 'totals' ->> 'itemTotalPaise')::bigint;
  v_name text := nullif(trim(coalesce(p ->> 'customerName', '')), '');
  v_replaces public.orders;
  v_due bigint := 0;
  v_advance bigint := 0;
  v_advance_received bigint;
begin
  select * into v_existing from public.orders where id = (p ->> 'id')::uuid;
  if v_existing.id is not null then
    if v_existing.device_id <> v_device.id then
      raise exception 'Bill id belongs to another device.' using errcode = '23505';
    end if;
    return jsonb_build_object('id', v_existing.id, 'billNumber', v_existing.bill_number, 'status', 'already_saved');
  end if;

  if (p ->> 'outletId')::uuid is distinct from v_device.outlet_id then
    raise exception 'This device bills for another outlet.' using errcode = '22023';
  end if;
  select * into v_outlet from public.outlets where id = v_device.outlet_id;

  v_expected := v_outlet.code || '-' || v_device.code || '/' || (p ->> 'financialYear') || '/'
    || lpad(p ->> 'billSeq', 6, '0');
  if p ->> 'billNumber' is distinct from v_expected then
    raise exception 'Bill number % should be %.', p ->> 'billNumber', v_expected using errcode = '22023';
  end if;

  if v_billed_by is not null then
    select role into v_biller_role from public.memberships
    where id = v_billed_by and org_id = v_device.org_id;
    if v_biller_role is null then
      raise exception 'Billed by someone outside this business.' using errcode = '22023';
    end if;
  end if;

  for v_line in select * from jsonb_array_elements(p -> 'lines') loop
    v_sum := v_sum + (v_line ->> 'lineTotalPaise')::bigint;
  end loop;
  for v_payment in select * from jsonb_array_elements(p -> 'payments') loop
    v_paid := v_paid + (v_payment ->> 'amountPaise')::bigint;
  end loop;
  if jsonb_array_length(p -> 'lines') = 0 or v_sum <> v_item_total then
    raise exception 'Bill lines don''t add up.' using errcode = '22023';
  end if;
  if v_paid <> (p -> 'totals' ->> 'totalPaise')::bigint then
    raise exception 'Payments don''t add up to the bill.' using errcode = '22023';
  end if;
  -- An edited bill points at the one it replaces (voided with a reason); same outlet only.
  if p ->> 'replacesOrderId' is not null then
    select * into v_replaces from public.orders
    where id = (p ->> 'replacesOrderId')::uuid and outlet_id = v_device.outlet_id;
  end if;
  if v_discount < 0 or v_discount > v_item_total then
    raise exception 'The discount is more than the bill.' using errcode = '22023';
  end if;

  if p -> 'discountApprovedBy' ->> 'membershipId' is not null then
    select * into v_approver from public.memberships
    where id = (p -> 'discountApprovedBy' ->> 'membershipId')::uuid and org_id = v_device.org_id
      and role in ('owner', 'manager')
      and (role = 'owner' or v_device.outlet_id = any (outlet_ids));
  end if;

  insert into public.orders (
    id, org_id, outlet_id, device_id, financial_year, bill_seq, bill_number, business_date,
    order_type, customer_phone, billed_by, billed_by_name, gst_scheme, prices_include_tax,
    tax_rounding, item_total_paise, taxable_paise, cgst_paise, sgst_paise, round_off_paise,
    total_paise, created_at, shift_id, discount_paise, discount_reason, discount_approved_by,
    bill_discount, table_label, customer_name, replaces_order_id
  ) values (
    (p ->> 'id')::uuid, v_device.org_id, v_device.outlet_id, v_device.id, p ->> 'financialYear',
    (p ->> 'billSeq')::int, p ->> 'billNumber', (p ->> 'businessDate')::date, p ->> 'orderType',
    p ->> 'customerPhone', v_billed_by, p -> 'billedBy' ->> 'name', p -> 'tax' ->> 'gstScheme',
    (p -> 'tax' ->> 'pricesIncludeTax')::boolean, p -> 'tax' ->> 'rounding',
    v_item_total, (p -> 'totals' ->> 'taxablePaise')::bigint,
    (p -> 'totals' ->> 'cgstPaise')::bigint, (p -> 'totals' ->> 'sgstPaise')::bigint,
    (p -> 'totals' ->> 'roundOffPaise')::bigint, (p -> 'totals' ->> 'totalPaise')::bigint,
    (p ->> 'createdAt')::timestamptz, (p ->> 'shiftId')::uuid, v_discount,
    nullif(trim(coalesce(p -> 'billDiscount' ->> 'reason', '')), ''), v_approver.id,
    case when jsonb_typeof(p -> 'billDiscount') = 'object' then p -> 'billDiscount' -> 'discount' end,
    nullif(trim(coalesce(p ->> 'table', '')), ''), left(v_name, 80), v_replaces.id
  );

  for v_line in select * from jsonb_array_elements(p -> 'lines') loop
    insert into public.order_items (
      id, org_id, outlet_id, order_id, item_id, name, variant_name, modifiers, unit_paise, qty,
      tax_rate_bp, line_total_paise, sort, discount_paise, note
    ) values (
      (v_line ->> 'id')::uuid, v_device.org_id, v_device.outlet_id, (p ->> 'id')::uuid,
      (v_line ->> 'itemId')::uuid, v_line ->> 'name', v_line ->> 'variantName',
      coalesce(v_line -> 'modifiers', '[]'), (v_line ->> 'unitPaise')::bigint,
      (v_line ->> 'qty')::int, (v_line ->> 'taxRateBp')::int, (v_line ->> 'lineTotalPaise')::bigint, v_i,
      coalesce((v_line ->> 'discountPaise')::bigint, 0), nullif(trim(coalesce(v_line ->> 'note', '')), '')
    );
    v_i := v_i + 1;
  end loop;

  for v_payment in select * from jsonb_array_elements(p -> 'payments') loop
    insert into public.payments (id, org_id, outlet_id, order_id, mode, amount_paise, tendered_paise, created_at)
    values (
      (v_payment ->> 'id')::uuid, v_device.org_id, v_device.outlet_id, (p ->> 'id')::uuid,
      (v_payment ->> 'mode')::public.payment_mode, (v_payment ->> 'amountPaise')::bigint,
      (v_payment ->> 'tenderedPaise')::bigint, (p ->> 'createdAt')::timestamptz
    );
  end loop;

  -- Money still owed (due) and money paid in advance. A due with no customer, or more advance
  -- than was taken for this order, is kept (the bill is printed) and flagged for the owner.
  select coalesce(sum(amount_paise) filter (where mode::text = 'due'), 0),
         coalesce(sum(amount_paise) filter (where mode::text = 'advance'), 0)
    into v_due, v_advance
  from public.payments where order_id = (p ->> 'id')::uuid;
  if v_due > 0 and p ->> 'customerPhone' is null then
    insert into public.audit_log (org_id, outlet_id, actor_membership_id, action, entity, entity_id, details)
    values (v_device.org_id, v_device.outlet_id, v_billed_by, 'order.due_without_customer', 'order',
            (p ->> 'id')::uuid, jsonb_build_object('billNumber', p ->> 'billNumber', 'duePaise', v_due));
  end if;
  if v_advance > 0 then
    select coalesce(sum(case when kind = 'refund' then -amount_paise else amount_paise end), 0)
      into v_advance_received
    from public.customer_receipts
    where order_id = (p ->> 'id')::uuid and kind in ('advance', 'refund');
    if v_advance > v_advance_received then
      insert into public.audit_log (org_id, outlet_id, actor_membership_id, action, entity, entity_id, details)
      values (v_device.org_id, v_device.outlet_id, v_billed_by, 'order.advance_mismatch', 'order',
              (p ->> 'id')::uuid,
              jsonb_build_object('billNumber', p ->> 'billNumber', 'advanceUsedPaise', v_advance,
                                 'advanceReceivedPaise', v_advance_received));
    end if;
  end if;

  -- The name typed at the counter is kept with the number (a due or a delivery needs one).
  if v_name is not null and p ->> 'customerPhone' is not null then
    insert into public.customers (org_id, phone, name)
    values (v_device.org_id, p ->> 'customerPhone', left(v_name, 80))
    on conflict (org_id, phone) do update set name = excluded.name
      where public.customers.name is distinct from excluded.name;
  end if;

  -- Discounts above the cashier's 10% go in the audit log, approved or not.
  if v_discount * 10000 > v_item_total * 1000 then
    insert into public.audit_log (org_id, outlet_id, actor_membership_id, action, entity, entity_id, details)
    values (
      v_device.org_id, v_device.outlet_id, coalesce(v_approver.id, v_billed_by), 'order.discount', 'order',
      (p ->> 'id')::uuid,
      jsonb_build_object(
        'billNumber', p ->> 'billNumber', 'itemTotalPaise', v_item_total, 'discountPaise', v_discount,
        'reason', p -> 'billDiscount' ->> 'reason', 'billedBy', p -> 'billedBy' ->> 'name',
        'approvedBy', v_approver.id,
        'approved', v_approver.id is not null or v_biller_role in ('owner', 'manager')
      )
    );
  end if;

  update public.devices set last_seen_at = now() where id = v_device.id;
  return jsonb_build_object('id', (p ->> 'id')::uuid, 'billNumber', p ->> 'billNumber', 'status', 'saved');
end;
$$;

create or replace function public.save_running_order(p jsonb, p_secret text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_device public.devices := private.authorised_device((p ->> 'deviceId')::uuid, p_secret);
  v_order jsonb := p -> 'order';
  v_id uuid := (v_order ->> 'id')::uuid;
  v_existing public.running_orders;
  v_status text;
  v_kot jsonb;
  v_old public.kots;
  v_change jsonb;
  v_approver uuid;
  v_kot_device public.devices;
  v_i int;
begin
  if (v_order ->> 'outletId')::uuid is distinct from v_device.outlet_id then
    raise exception 'This device works for another outlet.' using errcode = '22023';
  end if;

  select * into v_existing from public.running_orders where id = v_id for update;
  if v_existing.id is not null and v_existing.outlet_id <> v_device.outlet_id then
    raise exception 'That order is from another outlet.' using errcode = '22023';
  end if;

  v_status := v_order ->> 'status';
  if v_status not in ('open', 'billed', 'cancelled') then
    raise exception 'Unknown order status %.', v_status using errcode = '22023';
  end if;
  -- Only a bill on the server makes an order billed.
  if exists (select 1 from public.orders where id = v_id) then
    v_status := 'billed';
  elsif v_status = 'billed' then
    v_status := 'open';
  end if;

  if v_existing.id is null then
    if not exists (
      select 1 from public.devices
      where id = (v_order ->> 'deviceId')::uuid and outlet_id = v_device.outlet_id
    ) then
      raise exception 'That order was opened on a device from another outlet.' using errcode = '22023';
    end if;
    insert into public.running_orders (
      id, org_id, outlet_id, device_id, order_type, table_label, customer_phone, status,
      cancel_reason, opened_by, opened_by_name, opened_at, rev, closed_at, customer_name,
      scheduled_for, note, draft
    ) values (
      v_id, v_device.org_id, v_device.outlet_id, (v_order ->> 'deviceId')::uuid,
      v_order ->> 'orderType', nullif(trim(v_order ->> 'table'), ''), v_order ->> 'customerPhone',
      v_status, case when v_status = 'cancelled' then coalesce(v_order ->> 'cancelReason', 'Cancelled') end,
      private.member_of(v_device.org_id, v_order -> 'openedBy' ->> 'membershipId'),
      v_order -> 'openedBy' ->> 'name', (v_order ->> 'openedAt')::timestamptz,
      greatest(coalesce((v_order ->> 'rev')::int, 1), 1),
      case when v_status <> 'open' then now() end,
      nullif(trim(v_order ->> 'customerName'), ''), (v_order ->> 'scheduledFor')::timestamptz,
      nullif(trim(v_order ->> 'note'), ''), p -> 'cart'
    );
  elsif v_existing.status = 'open' and (v_order ->> 'rev')::int > v_existing.rev then
    update public.running_orders set
      order_type = v_order ->> 'orderType',
      table_label = nullif(trim(v_order ->> 'table'), ''),
      customer_phone = v_order ->> 'customerPhone',
      customer_name = nullif(trim(v_order ->> 'customerName'), ''),
      scheduled_for = (v_order ->> 'scheduledFor')::timestamptz,
      note = nullif(trim(v_order ->> 'note'), ''),
      draft = p -> 'cart',
      status = v_status,
      cancel_reason = case when v_status = 'cancelled' then coalesce(v_order ->> 'cancelReason', 'Cancelled') end,
      rev = (v_order ->> 'rev')::int,
      closed_at = case when v_status <> 'open' then now() end,
      updated_at = now()
    where id = v_id;
    if v_status = 'cancelled' then
      insert into public.audit_log (org_id, outlet_id, actor_membership_id, action, entity, entity_id, details)
      values (v_device.org_id, v_device.outlet_id, null, 'order.cancel_running', 'running_order', v_id,
              jsonb_build_object('reason', v_order ->> 'cancelReason', 'deviceId', v_device.id));
    end if;
  end if;

  for v_kot in select * from jsonb_array_elements(coalesce(p -> 'kots', '[]')) loop
    if (v_kot ->> 'orderId')::uuid <> v_id then
      raise exception 'A KOT belongs to another order.' using errcode = '22023';
    end if;
    select * into v_old from public.kots where id = (v_kot ->> 'id')::uuid for update;

    if v_old.id is null then
      select * into v_kot_device from public.devices
      where id = (v_kot ->> 'deviceId')::uuid and outlet_id = v_device.outlet_id;
      if v_kot_device.id is null then
        raise exception 'That KOT was made on a device from another outlet.' using errcode = '22023';
      end if;
      insert into public.kots (
        id, org_id, outlet_id, order_id, device_id, device_code, business_date, kot_seq, items,
        version, cancelled, changes, created_by, created_by_name, created_at
      ) values (
        (v_kot ->> 'id')::uuid, v_device.org_id, v_device.outlet_id, v_id, v_kot_device.id,
        v_kot_device.code, (v_kot ->> 'businessDate')::date, (v_kot ->> 'seq')::int, v_kot -> 'items',
        (v_kot ->> 'version')::int, coalesce((v_kot ->> 'cancelled')::boolean, false),
        coalesce(v_kot -> 'changes', '[]'),
        private.member_of(v_device.org_id, v_kot -> 'createdBy' ->> 'membershipId'),
        v_kot -> 'createdBy' ->> 'name', (v_kot ->> 'createdAt')::timestamptz
      );
      v_old.changes := '[]';
      v_old.kitchen_status := 'new';
    elsif v_old.outlet_id <> v_device.outlet_id then
      raise exception 'That KOT is from another outlet.' using errcode = '22023';
    elsif (v_kot ->> 'version')::int > v_old.version then
      update public.kots set
        items = v_kot -> 'items',
        version = (v_kot ->> 'version')::int,
        cancelled = coalesce((v_kot ->> 'cancelled')::boolean, false),
        changes = coalesce(v_kot -> 'changes', '[]'),
        updated_at = now()
      where id = v_old.id;
    else
      continue;
    end if;

    -- New changes go in the audit log. Taking off what the kitchen already made needs a manager:
    -- kept and flagged when there isn't one, never refused (the customer has already been told).
    v_i := 0;
    for v_change in select * from jsonb_array_elements(coalesce(v_kot -> 'changes', '[]')) loop
      v_i := v_i + 1;
      if v_i <= jsonb_array_length(v_old.changes) then
        continue;
      end if;
      v_approver := null;
      if v_change -> 'approvedBy' ->> 'membershipId' is not null then
        select id into v_approver from public.memberships
        where id = (v_change -> 'approvedBy' ->> 'membershipId')::uuid and org_id = v_device.org_id
          and (role = 'owner' or (role = 'manager' and v_device.outlet_id = any (outlet_ids)));
      end if;
      insert into public.audit_log (org_id, outlet_id, actor_membership_id, action, entity, entity_id, details)
      values (
        v_device.org_id, v_device.outlet_id,
        private.member_of(v_device.org_id, v_change -> 'by' ->> 'membershipId'),
        case when coalesce((v_kot ->> 'cancelled')::boolean, false)
               and v_i = jsonb_array_length(v_kot -> 'changes') then 'kot.cancel' else 'kot.edit' end,
        'kot', (v_kot ->> 'id')::uuid,
        jsonb_build_object(
          'kot', v_kot ->> 'seq', 'deviceId', v_kot ->> 'deviceId', 'reason', v_change ->> 'reason',
          'removed', v_change -> 'removed', 'by', v_change -> 'by' ->> 'name',
          'approvedBy', v_approver,
          'kitchenStatus', v_old.kitchen_status,
          'unapproved', v_old.kitchen_status in ('ready', 'served') and v_approver is null
        )
      );
    end loop;
  end loop;

  update public.devices set last_seen_at = now() where id = v_device.id;
  return jsonb_build_object('id', v_id, 'status', (select status from public.running_orders where id = v_id));
end;
$$;

create or replace function public.outlet_live(p_outlet uuid, p_device uuid default null, p_secret text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.check_outlet_access(p_outlet, p_device, p_secret);
  return coalesce((
    select jsonb_agg(o.doc order by o.opened_at)
    from (
      select r.opened_at, jsonb_build_object(
        'id', r.id, 'outletId', r.outlet_id, 'deviceId', r.device_id, 'orderType', r.order_type,
        'table', r.table_label, 'customerPhone', r.customer_phone, 'openedAt', r.opened_at,
        'openedBy', jsonb_build_object('membershipId', r.opened_by, 'name', r.opened_by_name),
        'status', r.status, 'cancelReason', r.cancel_reason, 'rev', r.rev,
        'customerName', r.customer_name, 'scheduledFor', r.scheduled_for, 'note', r.note,
        'draft', r.draft,
        'advances', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', c.id, 'kind', c.kind, 'mode', c.mode, 'amountPaise', c.amount_paise, 'at', c.created_at
          ) order by c.created_at)
          from public.customer_receipts c where c.order_id = r.id
        ), '[]'),
        'billNumber', (select b.bill_number from public.orders b where b.id = r.id),
        'kots', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', k.id, 'orderId', k.order_id, 'deviceId', k.device_id, 'deviceCode', k.device_code,
            'outletId', k.outlet_id, 'businessDate', k.business_date, 'seq', k.kot_seq,
            'createdAt', k.created_at,
            'createdBy', jsonb_build_object('membershipId', k.created_by, 'name', k.created_by_name),
            'items', k.items, 'version', k.version, 'cancelled', k.cancelled, 'changes', k.changes,
            'kitchenStatus', k.kitchen_status, 'readyAt', k.ready_at, 'servedAt', k.served_at
          ) order by k.created_at)
          from public.kots k where k.order_id = r.id
        ), '[]')
      ) as doc
      from public.running_orders r
      where r.outlet_id = p_outlet
        and (
          r.status = 'open'
          or (r.opened_at > now() - interval '24 hours' and exists (
            select 1 from public.kots k
            where k.order_id = r.id and not k.cancelled
              and (k.kitchen_status <> 'served' or k.served_at > now() - interval '2 hours')
          ))
        )
      order by r.opened_at desc
      limit 200
    ) o
  ), '[]');
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Changing how a paid bill was paid (the wrong mode tapped: UPI taken as cash, a due paid on the
-- spot). p { orderId, deviceId, payments: [{ id, mode, amountPaise, tenderedPaise }], reason,
-- approvedBy (membershipId), at }. Approved by a manager or the owner (PIN checked on the device,
-- like a void). The old payments go in the audit log. Bills paid from an advance keep their
-- payments. Idempotent: sending the same change again is harmless.
-- ---------------------------------------------------------------------------------------------
create function public.change_payments(p jsonb, p_secret text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_device public.devices := private.authorised_device((p ->> 'deviceId')::uuid, p_secret);
  v_order public.orders;
  v_approver public.memberships;
  v_old jsonb;
  v_part jsonb;
  v_sum bigint := 0;
begin
  select * into v_order from public.orders where id = (p ->> 'orderId')::uuid for update;
  if v_order.id is null or v_order.outlet_id <> v_device.outlet_id then
    raise exception 'That bill isn''t from this outlet.' using errcode = '22023';
  end if;
  if v_order.status = 'void' then
    raise exception 'That bill is void.' using errcode = '22023';
  end if;
  if length(trim(coalesce(p ->> 'reason', ''))) < 3 then
    raise exception 'Say why the payment changed.' using errcode = '22023';
  end if;

  -- Already done (the same change sent again).
  if (select coalesce(array_agg(id order by id), '{}') from public.payments where order_id = v_order.id)
     = (select coalesce(array_agg((x ->> 'id')::uuid order by (x ->> 'id')::uuid), '{}')
        from jsonb_array_elements(p -> 'payments') x) then
    return jsonb_build_object('id', v_order.id, 'status', 'already_changed');
  end if;

  select * into v_approver from public.memberships
  where id = (p ->> 'approvedBy')::uuid and org_id = v_order.org_id
    and role in ('owner', 'manager')
    and (role = 'owner' or v_order.outlet_id = any (outlet_ids));
  if v_approver.id is null then
    raise exception 'A manager or the owner must approve the change.' using errcode = '42501';
  end if;

  if exists (select 1 from public.payments where order_id = v_order.id and mode::text = 'advance') then
    raise exception 'A bill paid from an advance keeps its payments.' using errcode = '22023';
  end if;
  if jsonb_array_length(coalesce(p -> 'payments', '[]')) = 0 then
    raise exception 'Say how it was paid.' using errcode = '22023';
  end if;
  for v_part in select * from jsonb_array_elements(p -> 'payments') loop
    if v_part ->> 'mode' not in ('cash', 'upi', 'card', 'due') or (v_part ->> 'amountPaise')::bigint <= 0 then
      raise exception 'A payment must be cash, UPI, card or due, and more than zero.' using errcode = '22023';
    end if;
    if v_part ->> 'mode' = 'due' and v_order.customer_phone is null then
      raise exception 'A due needs the customer''s phone on the bill.' using errcode = '22023';
    end if;
    v_sum := v_sum + (v_part ->> 'amountPaise')::bigint;
  end loop;
  if v_sum <> v_order.total_paise then
    raise exception 'Payments don''t add up to the bill.' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('mode', mode, 'amountPaise', amount_paise) order by created_at), '[]')
    into v_old from public.payments where order_id = v_order.id;
  delete from public.payments where order_id = v_order.id;
  for v_part in select * from jsonb_array_elements(p -> 'payments') loop
    insert into public.payments (id, org_id, outlet_id, order_id, mode, amount_paise, tendered_paise, created_at)
    values (
      (v_part ->> 'id')::uuid, v_order.org_id, v_order.outlet_id, v_order.id,
      (v_part ->> 'mode')::public.payment_mode, (v_part ->> 'amountPaise')::bigint,
      (v_part ->> 'tenderedPaise')::bigint, v_order.created_at
    );
  end loop;

  insert into public.audit_log (org_id, outlet_id, actor_membership_id, action, entity, entity_id, details)
  values (
    v_order.org_id, v_order.outlet_id, v_approver.id, 'order.payment_change', 'order', v_order.id,
    jsonb_build_object('billNumber', v_order.bill_number, 'reason', trim(p ->> 'reason'),
                       'from', v_old,
                       'to', (select jsonb_agg(jsonb_build_object('mode', x ->> 'mode', 'amountPaise', (x ->> 'amountPaise')::bigint))
                              from jsonb_array_elements(p -> 'payments') x),
                       'deviceId', v_device.id, 'at', p ->> 'at')
  );
  return jsonb_build_object('id', v_order.id, 'status', 'changed');
end;
$$;

revoke all on function public.change_payments from public;
grant execute on function public.change_payments to anon, authenticated;
