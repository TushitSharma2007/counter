-- Billing extras (CLAUDE.md §5 item 3): line and bill discounts, item notes, dine-in tables.
--
-- Discounts come off before GST (the device works the totals out in @repo/pos-core). Cashiers
-- may give up to 10% of the item total; above that a manager approves with their PIN on the
-- device. The server re-checks that rule. A bill that breaks it is still saved, because it is
-- already printed and paid and its serial number must not go missing, but it is flagged in the
-- audit log for the owner.

alter table public.orders
  add column discount_paise bigint not null default 0 check (discount_paise >= 0),
  add column discount_reason text check (length(discount_reason) <= 120),
  add column discount_approved_by uuid references public.memberships (id) on delete set null,
  add column bill_discount jsonb,
  add column table_label text check (length(table_label) <= 20);

alter table public.order_items
  add column discount_paise bigint not null default 0 check (discount_paise >= 0),
  add column note text check (length(note) <= 140);

alter table public.orders add constraint orders_discount_not_above_items
  check (discount_paise <= item_total_paise);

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
    bill_discount, table_label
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
    nullif(trim(coalesce(p ->> 'table', '')), '')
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
