-- Day close v2 (docs/PARITY_PLAN.md §7.1): the café's OPENING/CLOSING sheet, built in.
--
-- * Opening and closing cash can be counted note by note (₹500 × 12 …); the counts are kept.
-- * At close the cashier also types the UPI and card actually received (UPI app, card machine),
--   so the log book shows POS against actual for every mode, not just cash.
-- * Cash movements say what they were: a top-up of change, the owner taking cash (withdrawal), an
--   expense paid from the drawer (which also goes into Expenses, for profit and loss), or other.
-- * Also: a customer's name typed at billing is kept only when the back office isn't locked, so a
--   locked subscription can never stop a bill from syncing.

-- A note count: { "500": 12, "200": 3, … } with whole, sensible counts of Indian notes and coins.
create function private.note_count(p jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_key text;
begin
  if p is null or jsonb_typeof(p) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p) <> 'object' then
    raise exception 'A note count must be an object.' using errcode = '22023';
  end if;
  for v_key in select jsonb_object_keys(p) loop
    if v_key not in ('500', '200', '100', '50', '20', '10', '5', '2', '1')
       or jsonb_typeof(p -> v_key) <> 'number'
       or (p ->> v_key)::numeric <> floor((p ->> v_key)::numeric)
       or (p ->> v_key)::numeric not between 0 and 99999 then
      raise exception 'Bad note count for %.', v_key using errcode = '22023';
    end if;
  end loop;
  return p;
end;
$$;
revoke all on function private.note_count from public, anon, authenticated;

alter table public.shifts
  add column opening_count jsonb,
  add column closing_count jsonb,
  add column counted_upi_paise bigint check (counted_upi_paise between 0 and 100000000000),
  add column counted_card_paise bigint check (counted_card_paise between 0 and 100000000000);

alter table public.cash_movements
  add column purpose text not null default 'other'
    check (purpose in ('other', 'top_up', 'withdrawal', 'expense')),
  add column category text check (length(trim(category)) between 1 and 40),
  add constraint cash_movements_purpose_direction check (
    purpose = 'other' or (purpose = 'top_up' and kind = 'in')
    or (purpose in ('withdrawal', 'expense') and kind = 'out')),
  add constraint cash_movements_expense_category check ((purpose = 'expense') = (category is not null));

-- An expense paid from a drawer is entered at the counter (by whoever signed in with a PIN), so it
-- may have no signed-in creator; it points at the drawer it came out of.
alter table public.expenses
  alter column created_by drop not null,
  add column shift_id uuid;
create index expenses_shift_id_idx on public.expenses (shift_id) where shift_id is not null;

create or replace function public.record_shift(p jsonb, p_secret text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_device public.devices;
  v_shift public.shifts;
  v_s jsonb;
  v_by uuid;
begin
  if p ->> 'kind' = 'open' then
    v_s := p -> 'shift';
    v_device := private.authorised_device((v_s ->> 'deviceId')::uuid, p_secret);
    if v_device.kind <> 'counter' then
      raise exception 'Only counter tablets keep a cash drawer.' using errcode = '22023';
    end if;
    v_by := (v_s ->> 'openedBy')::uuid;
  elsif p ->> 'kind' = 'cash' then
    v_s := p -> 'movement';
    v_by := (v_s ->> 'by')::uuid;
  elsif p ->> 'kind' = 'close' then
    v_s := p -> 'close';
    v_by := (v_s ->> 'closedBy')::uuid;
  else
    raise exception 'Unknown shift event.' using errcode = '22023';
  end if;

  if p ->> 'kind' <> 'open' then
    select * into v_shift from public.shifts where id = (v_s ->> 'shiftId')::uuid;
    if v_shift.id is null then
      -- The outbox always sends the open first, so this is a real problem, not a race.
      raise exception 'That shift isn''t on the server.' using errcode = '22023';
    end if;
    v_device := private.authorised_device(v_shift.device_id, p_secret);
  end if;

  if v_by is not null
     and not exists (select 1 from public.memberships where id = v_by and org_id = v_device.org_id) then
    raise exception 'Someone outside this business.' using errcode = '22023';
  end if;

  if p ->> 'kind' = 'open' then
    if exists (select 1 from public.shifts where id = (v_s ->> 'id')::uuid) then
      return jsonb_build_object('status', 'already_saved');
    end if;
    if exists (select 1 from public.shifts where device_id = v_device.id and closed_at is null) then
      raise exception 'This tablet already has an open day. Close it first.' using errcode = '23505';
    end if;
    insert into public.shifts (id, org_id, outlet_id, device_id, business_date, opened_at, opened_by,
                               opened_by_name, opening_cash_paise, opening_count)
    values ((v_s ->> 'id')::uuid, v_device.org_id, v_device.outlet_id, v_device.id,
            (v_s ->> 'businessDate')::date, (v_s ->> 'openedAt')::timestamptz, v_by,
            v_s ->> 'openedByName', (v_s ->> 'openingCashPaise')::bigint,
            private.note_count(v_s -> 'openingCount'));
  elsif p ->> 'kind' = 'cash' then
    insert into public.cash_movements (id, org_id, outlet_id, shift_id, kind, amount_paise, reason,
                                       by_membership, by_name, created_at, purpose, category)
    values ((v_s ->> 'id')::uuid, v_shift.org_id, v_shift.outlet_id, v_shift.id, v_s ->> 'kind',
            (v_s ->> 'amountPaise')::bigint, trim(v_s ->> 'reason'), v_by, v_s ->> 'byName',
            (v_s ->> 'at')::timestamptz, coalesce(v_s ->> 'purpose', 'other'),
            nullif(trim(coalesce(v_s ->> 'category', '')), ''))
    on conflict (id) do nothing;
    -- Paid from the drawer: it is also the business's expense (same id), for profit and loss.
    -- If the back office is locked (subscription ended) the drawer still counts it; only the
    -- copy in Expenses waits for the owner.
    if v_s ->> 'purpose' = 'expense' then
      begin
        insert into public.expenses (id, org_id, outlet_id, spent_on, category, amount_paise, paid_via,
                                     note, created_by, shift_id)
        values ((v_s ->> 'id')::uuid, v_shift.org_id, v_shift.outlet_id, v_shift.business_date,
                trim(v_s ->> 'category'), (v_s ->> 'amountPaise')::bigint, 'cash',
                left(trim(v_s ->> 'reason') || ' (paid from the drawer by ' || (v_s ->> 'byName') || ')', 300),
                (select user_id from public.memberships where id = v_by), v_shift.id)
        on conflict (id) do nothing;
      exception when insufficient_privilege then
        null;
      end;
    end if;
  else
    update public.shifts set
      closed_at = (v_s ->> 'closedAt')::timestamptz,
      closed_by = v_by,
      closed_by_name = v_s ->> 'closedByName',
      counted_cash_paise = (v_s ->> 'countedCashPaise')::bigint,
      expected_cash_paise = (v_s ->> 'expectedCashPaise')::bigint,
      closing_count = private.note_count(v_s -> 'closingCount'),
      counted_upi_paise = (v_s ->> 'countedUpiPaise')::bigint,
      counted_card_paise = (v_s ->> 'countedCardPaise')::bigint,
      note = nullif(trim(coalesce(v_s ->> 'note', '')), '')
    where id = v_shift.id and closed_at is null;
  end if;

  update public.devices set last_seen_at = now() where id = v_device.id;
  return jsonb_build_object('status', 'saved');
end;
$$;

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
  coalesce(cm.expense_paise, 0)::bigint as drawer_expense_paise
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
  -- Never at the cost of the bill: with the back office locked the name simply isn't kept.
  if v_name is not null and p ->> 'customerPhone' is not null then
    begin
      insert into public.customers (org_id, phone, name)
      values (v_device.org_id, p ->> 'customerPhone', left(v_name, 80))
      on conflict (org_id, phone) do update set name = excluded.name
        where public.customers.name is distinct from excluded.name;
    exception when insufficient_privilege then
      null;
    end;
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
