-- Dues, advances and replaced bills: receipts come only from real devices and are idempotent,
-- bills record dues and advances (flagging what doesn't add up), balances are right, cash receipts
-- move the drawer's expected cash, and tenant B sees nothing of tenant A.
begin;
select plan(24);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a1', 'cashier-a1@test.local'),
  ('b0000000-0000-0000-0000-00000000000b', 'owner-b@test.local');
insert into public.profiles (id, full_name) values
  ('a0000000-0000-0000-0000-00000000000a', 'Owner A'),
  ('a0000000-0000-0000-0000-0000000000a1', 'Cashier A1'),
  ('b0000000-0000-0000-0000-00000000000b', 'Owner B');
insert into public.orgs (id, name, slug) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a'),
  ('b1000000-0000-0000-0000-000000000000', 'Org B', 'org-b');
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE');
insert into public.memberships (id, org_id, user_id, role, outlet_ids) values
  ('a2000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('a2000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a1', 'cashier', '{a1000000-0000-0000-0000-0000000000a1}'),
  ('b2000000-0000-0000-0000-00000000000b', 'b1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-00000000000b', 'owner', '{}');
insert into public.devices (id, org_id, outlet_id, code, label, kind, secret_hash) values
  ('d0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T1', 'Counter', 'counter', encode(extensions.digest('secret-one', 'sha256'), 'hex')),
  ('d0000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T2', 'Second counter', 'counter', encode(extensions.digest('secret-two', 'sha256'), 'hex'));
insert into public.shifts (id, org_id, outlet_id, device_id, business_date, opened_at, opened_by_name, opening_cash_paise) values
  ('5a000000-0000-7000-8000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'd0000000-0000-0000-0000-000000000001', '2026-12-07', '2026-12-07T03:00:00Z', 'Cashier A1', 100000),
  ('5a000000-0000-7000-8000-000000000002', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'd0000000-0000-0000-0000-000000000002', '2026-12-07', '2026-12-07T03:00:00Z', 'Cashier A1', 0);

create function pg_temp.receipt(p_id text, p_kind text, p_amount bigint, p_mode text default 'cash',
                                p_order text default null, p_shift text default '5a000000-0000-7000-8000-000000000001')
returns jsonb language sql as $$
  select jsonb_build_object(
    'id', p_id, 'deviceId', 'd0000000-0000-0000-0000-000000000001', 'shiftId', p_shift,
    'businessDate', '2026-12-07', 'kind', p_kind, 'customerPhone', '9826012345', 'orderId', p_order,
    'mode', p_mode, 'amountPaise', p_amount, 'note', null,
    'by', jsonb_build_object('membershipId', 'a2000000-0000-0000-0000-0000000000a1', 'name', 'Cashier A1'),
    'at', '2026-12-07T06:00:00Z');
$$;
-- A ₹149 bill paid by the given parts, e.g. '[["advance",5000],["due",9900]]'.
create function pg_temp.bill(p_id text, p_seq int, p_parts jsonb, p_phone text default '9826012345',
                             p_name text default 'Ravi Verma', p_replaces text default null)
returns jsonb language sql as $$
  select jsonb_build_object(
    'id', p_id, 'deviceId', 'd0000000-0000-0000-0000-000000000001', 'outletId', 'a1000000-0000-0000-0000-0000000000a1',
    'financialYear', '2627', 'billSeq', p_seq, 'billNumber', 'AONE-T1/2627/' || lpad(p_seq::text, 6, '0'),
    'businessDate', '2026-12-07', 'createdAt', '2026-12-07T07:00:00Z', 'orderType', 'takeaway',
    'customerPhone', p_phone, 'customerName', p_name, 'replacesOrderId', p_replaces,
    'shiftId', '5a000000-0000-7000-8000-000000000001',
    'billedBy', jsonb_build_object('membershipId', 'a2000000-0000-0000-0000-0000000000a1', 'name', 'Cashier A1'),
    'tax', jsonb_build_object('gstScheme', 'regular', 'pricesIncludeTax', true, 'rounding', 'bill'),
    'totals', jsonb_build_object('itemTotalPaise', 14900, 'taxablePaise', 14190, 'cgstPaise', 355,
                                 'sgstPaise', 355, 'roundOffPaise', 0, 'totalPaise', 14900),
    'lines', jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid(), 'itemId', null, 'name', 'Cold Coffee', 'variantName', null, 'modifiers', '[]'::jsonb,
      'unitPaise', 14900, 'qty', 1, 'taxRateBp', 500, 'lineTotalPaise', 14900)),
    'payments', (select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'mode', part ->> 0,
                                                     'amountPaise', (part ->> 1)::bigint, 'tenderedPaise', null))
                 from jsonb_array_elements(p_parts) part));
$$;
grant execute on function pg_temp.receipt, pg_temp.bill to anon, authenticated;

-- An advance order: a running order with a date, and ₹50 taken in cash ---------------------------
set local role anon;
select public.save_running_order(jsonb_build_object(
  'deviceId', 'd0000000-0000-0000-0000-000000000001',
  'order', jsonb_build_object(
    'id', '01940000-0000-7000-8000-000000000001', 'outletId', 'a1000000-0000-0000-0000-0000000000a1',
    'deviceId', 'd0000000-0000-0000-0000-000000000001', 'orderType', 'takeaway', 'table', null,
    'customerPhone', '9826012345', 'customerName', 'Ravi Verma', 'scheduledFor', '2026-12-09T11:30:00Z',
    'note', 'Birthday, 20 cups', 'openedAt', '2026-12-07T06:00:00Z',
    'openedBy', jsonb_build_object('membershipId', 'a2000000-0000-0000-0000-0000000000a1', 'name', 'Cashier A1'),
    'status', 'open', 'rev', 1),
  'kots', '[]'::jsonb), 'secret-one');

select is(public.record_receipt(pg_temp.receipt('01940000-0000-7000-8000-0000000000a1', 'advance', 5000, p_order => '01940000-0000-7000-8000-000000000001'), 'secret-one') ->> 'status',
  'saved', 'a counter tablet records an advance with its own key');
select is(public.record_receipt(pg_temp.receipt('01940000-0000-7000-8000-0000000000a1', 'advance', 5000, p_order => '01940000-0000-7000-8000-000000000001'), 'secret-one') ->> 'status',
  'already_saved', 'sending it again is harmless');
select throws_ok($$select public.record_receipt(pg_temp.receipt('01940000-0000-7000-8000-0000000000a2', 'due', 100), 'wrong')$$,
  '28000', null, 'a wrong device key is refused');
select throws_ok($$select public.record_receipt(pg_temp.receipt('01940000-0000-7000-8000-0000000000a3', 'due', 100, p_shift => '5a000000-0000-7000-8000-000000000002'), 'secret-one')$$,
  '22023', null, 'a receipt can''t go into another tablet''s drawer');
select throws_ok($$select public.record_receipt(pg_temp.receipt('01940000-0000-7000-8000-0000000000a4', 'advance', 100), 'secret-one')$$,
  '23514', null, 'an advance must name its order');

select is((public.outlet_live('a1000000-0000-0000-0000-0000000000a1', 'd0000000-0000-0000-0000-000000000002', 'secret-two') -> 0 ->> 'scheduledFor')::timestamptz
            || ' ' || (public.outlet_live('a1000000-0000-0000-0000-0000000000a1', 'd0000000-0000-0000-0000-000000000002', 'secret-two') -> 0 ->> 'customerName'),
  '2026-12-09 11:30:00+00 Ravi Verma', 'the live view shows the advance order''s date and customer');
select is((public.outlet_live('a1000000-0000-0000-0000-0000000000a1', 'd0000000-0000-0000-0000-000000000002', 'secret-two') -> 0 -> 'advances' -> 0 ->> 'amountPaise')::bigint,
  5000::bigint, 'and the advance taken');

-- Its bill: ₹50 from the advance, ₹99 on due ---------------------------------------------------
select is(public.upsert_order(pg_temp.bill('01940000-0000-7000-8000-000000000001', 1, '[["advance",5000],["due",9900]]'), 'secret-one') ->> 'status',
  'saved', 'a bill paid by advance and due is saved');
reset role;
select is((select status from public.running_orders where id = '01940000-0000-7000-8000-000000000001'),
  'billed', 'the bill closes the advance order');
select is((select name from public.customers where org_id = 'a1000000-0000-0000-0000-000000000000' and phone = '9826012345'), 'Ravi Verma',
  'the name typed at the counter is kept with the number');
select is((select count(*)::int from public.audit_log where org_id = 'a1000000-0000-0000-0000-000000000000' and action in ('order.advance_mismatch', 'order.due_without_customer')),
  0, 'nothing is flagged when the advance was taken and the due has a customer');

-- Bills that don't add up are kept and flagged ---------------------------------------------------
set local role anon;
select public.upsert_order(pg_temp.bill('01940000-0000-7000-8000-000000000002', 2, '[["advance",3000],["cash",11900]]'), 'secret-one');
select public.upsert_order(pg_temp.bill('01940000-0000-7000-8000-000000000003', 3, '[["due",14900]]', p_phone => null, p_name => null), 'secret-one');
reset role;
select is((select count(*)::int from public.audit_log where org_id = 'a1000000-0000-0000-0000-000000000000' and action = 'order.advance_mismatch'), 1,
  'an advance nobody took is flagged');
select is((select count(*)::int from public.audit_log where org_id = 'a1000000-0000-0000-0000-000000000000' and action = 'order.due_without_customer'), 1,
  'a due with no customer is flagged');

-- Balances ------------------------------------------------------------------------------------
set local role anon;
select public.record_receipt(pg_temp.receipt('01940000-0000-7000-8000-0000000000a5', 'due', 4000, 'upi'), 'secret-one');
select public.record_receipt(pg_temp.receipt('01940000-0000-7000-8000-0000000000a6', 'due', 2000, 'cash'), 'secret-one');
set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-0000-0000-0000000000a1", "role": "authenticated"}';
select is((public.customer_due('a1000000-0000-0000-0000-000000000000', '9826012345') ->> 'balancePaise')::bigint,
  3900::bigint, 'at the counter: ₹99 given on due, ₹60 paid back, ₹39 still owed');
select throws_ok($$select public.due_list('a1000000-0000-0000-0000-000000000000')$$,
  '42501', null, 'a cashier can''t list everyone who owes');

set local request.jwt.claims to '{"sub": "a0000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is((public.due_list('a1000000-0000-0000-0000-000000000000') ->> 'outstandingPaise')::bigint,
  3900::bigint, 'the owner sees the outstanding total');
select is((select dues_received_paise + advances_received_paise from public.shift_summaries
           where id = '5a000000-0000-7000-8000-000000000001'),
  11000::bigint, 'the log book counts dues and advances received');
-- Opening ₹1000 + bill 2's ₹119 cash + ₹50 advance and ₹20 due in cash (the ₹40 UPI isn't in the drawer).
select is((select expected_cash_paise from public.shift_summaries where id = '5a000000-0000-7000-8000-000000000001'),
  118900::bigint, 'cash receipts go into the drawer''s expected cash');

-- Changing how a bill was paid --------------------------------------------------------------
reset role;
set local role anon;
select throws_ok($$select public.change_payments(jsonb_build_object('orderId', '01940000-0000-7000-8000-000000000003',
  'deviceId', 'd0000000-0000-0000-0000-000000000001', 'reason', 'Paid by UPI', 'approvedBy', 'a2000000-0000-0000-0000-0000000000a1',
  'payments', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'mode', 'upi', 'amountPaise', 14900))), 'secret-one')$$,
  '42501', null, 'a cashier can''t approve a payment change');
select throws_ok($$select public.change_payments(jsonb_build_object('orderId', '01940000-0000-7000-8000-000000000003',
  'deviceId', 'd0000000-0000-0000-0000-000000000001', 'reason', 'Paid by UPI', 'approvedBy', 'a2000000-0000-0000-0000-00000000000a',
  'payments', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'mode', 'upi', 'amountPaise', 100))), 'secret-one')$$,
  '22023', null, 'the new payments must add up to the bill');
select is(public.change_payments(jsonb_build_object('orderId', '01940000-0000-7000-8000-000000000003',
  'deviceId', 'd0000000-0000-0000-0000-000000000001', 'reason', 'Paid by UPI', 'approvedBy', 'a2000000-0000-0000-0000-00000000000a',
  'payments', jsonb_build_array(jsonb_build_object('id', '01940000-0000-7000-8000-0000000000f1', 'mode', 'upi', 'amountPaise', 14900))), 'secret-one') ->> 'status',
  'changed', 'the owner approves a bill on due being paid by UPI');
reset role;
select is((select mode::text || ' ' || (select count(*) from public.audit_log where org_id = 'a1000000-0000-0000-0000-000000000000' and action = 'order.payment_change')
           from public.payments where order_id = '01940000-0000-7000-8000-000000000003'),
  'upi 1', 'the payment is changed and the old one is in the audit log');

set local role authenticated;
set local request.jwt.claims to '{"sub": "b0000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select count(*)::int from public.customer_receipts), 0, 'tenant B sees none of tenant A''s receipts');
select throws_ok($$select public.customer_due('a1000000-0000-0000-0000-000000000000', '9826012345')$$,
  '42501', null, 'and can''t look up their dues');

select * from finish();
rollback;
