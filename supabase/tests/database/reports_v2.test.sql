-- Reports v2: payment modes with dues and advances, expenses, drawers, order types, sizes sold,
-- counters and items taken off kitchen tickets; another business sees nothing.
begin;
select plan(9);


insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a9', 'manager-a2@test.local'),
  ('a0000000-0000-0000-0000-0000000000a8', 'manager-a1@test.local'),
  ('a0000000-0000-0000-0000-0000000000a1', 'cashier-a1@test.local'),
  ('b0000000-0000-0000-0000-00000000000b', 'owner-b@test.local');
insert into public.profiles (id, full_name) values
  ('a0000000-0000-0000-0000-00000000000a', 'Owner A'),
  ('a0000000-0000-0000-0000-0000000000a9', 'Manager A2'),
  ('a0000000-0000-0000-0000-0000000000a8', 'Manager A1'),
  ('a0000000-0000-0000-0000-0000000000a1', 'Cashier A1'),
  ('b0000000-0000-0000-0000-00000000000b', 'Owner B');
insert into public.orgs (id, name, slug) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a'),
  ('b1000000-0000-0000-0000-000000000000', 'Org B', 'org-b');
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE'),
  ('a1000000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000000', 'A Two', 'ATWO');
insert into public.memberships (id, org_id, user_id, role, outlet_ids) values
  ('a2000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('a2000000-0000-0000-0000-0000000000a9', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a9', 'manager', '{a1000000-0000-0000-0000-0000000000a2}'),
  ('a2000000-0000-0000-0000-0000000000a8', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a8', 'manager', '{a1000000-0000-0000-0000-0000000000a1}'),
  ('a2000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a1', 'cashier', '{a1000000-0000-0000-0000-0000000000a1}'),
  ('b2000000-0000-0000-0000-00000000000b', 'b1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-00000000000b', 'owner', '{}');
insert into public.devices (id, org_id, outlet_id, code, label, kind, secret_hash, user_id, revoked_at) values
  ('d0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T1', 'Counter', 'counter', encode(extensions.digest('secret-one', 'sha256'), 'hex'), null, null),
  ('d0000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T2', 'Owner A''s phone', 'personal', null, 'a0000000-0000-0000-0000-00000000000a', null),
  ('d0000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T3', 'Stolen', 'counter', encode(extensions.digest('secret-three', 'sha256'), 'hex'), null, now());

-- A bill as @repo/pos-core builds it: one Cold Coffee at ₹149, paid in cash.
create function pg_temp.bill(p_id text, p_device text, p_code text, p_seq int,
                             p_total bigint default 14900, p_paid bigint default 14900, p_outlet text default 'a1000000-0000-0000-0000-0000000000a1')
returns jsonb language sql as $$
  select jsonb_build_object(
    'id', p_id, 'deviceId', p_device, 'outletId', p_outlet, 'financialYear', '2627', 'billSeq', p_seq,
    'billNumber', 'AONE-' || p_code || '/2627/' || lpad(p_seq::text, 6, '0'),
    'businessDate', '2026-11-10', 'createdAt', '2026-11-10T06:00:00Z', 'orderType', 'counter',
    'customerPhone', null,
    'billedBy', jsonb_build_object('membershipId', 'a2000000-0000-0000-0000-0000000000a1', 'name', 'Cashier A1'),
    'tax', jsonb_build_object('gstScheme', 'regular', 'pricesIncludeTax', true, 'rounding', 'bill'),
    'totals', jsonb_build_object('itemTotalPaise', p_total, 'taxablePaise', 14190, 'cgstPaise', 355,
                                 'sgstPaise', 355, 'roundOffPaise', 0, 'totalPaise', p_total),
    'lines', jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid(), 'itemId', null, 'name', 'Cold Coffee', 'variantName', null, 'modifiers', '[]'::jsonb,
      'unitPaise', 14900, 'qty', 1, 'taxRateBp', 500, 'lineTotalPaise', 14900)),
    'payments', jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid(), 'mode', 'cash', 'amountPaise', p_paid, 'tenderedPaise', null))
  );
$$;
grant execute on function pg_temp.bill to anon, authenticated;

-- A Large Cold Coffee at the counter (cash), a takeaway paid by UPI, and one voided.
set local role anon;
select public.upsert_order(jsonb_set(pg_temp.bill('01900000-0000-7000-8000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'T1', 1),
  '{lines,0,variantName}', '"Large"'), 'secret-one');
select public.upsert_order(jsonb_set(jsonb_set(pg_temp.bill('01900000-0000-7000-8000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'T1', 2),
  '{orderType}', '"takeaway"'), '{payments,0,mode}', '"upi"'), 'secret-one');
select public.upsert_order(pg_temp.bill('01900000-0000-7000-8000-000000000003', 'd0000000-0000-0000-0000-000000000001', 'T1', 3), 'secret-one');
select public.void_order(jsonb_build_object('orderId', '01900000-0000-7000-8000-000000000003',
  'deviceId', 'd0000000-0000-0000-0000-000000000001', 'reason', 'Customer cancelled',
  'approvedBy', 'a2000000-0000-0000-0000-0000000000a8'), 'secret-one');
reset role;

-- The drawer, an expense paid from it and one paid by bank, a due paid back, and a KOT with an
-- item taken off.
insert into public.shifts (id, org_id, outlet_id, device_id, business_date, opened_at, opened_by_name,
                           opening_cash_paise, closed_at, closed_by_name, expected_cash_paise, counted_cash_paise) values
  ('5a000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'd0000000-0000-0000-0000-000000000001', '2026-11-10', '2026-11-10T03:00:00Z', 'Cashier A1',
   200000, '2026-11-10T16:00:00Z', 'Cashier A1', 204900, 204000);
insert into public.expenses (id, org_id, outlet_id, spent_on, category, amount_paise, paid_via, shift_id) values
  (gen_random_uuid(), 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '2026-11-10', 'Milk', 30000, 'cash',
   '5a000000-0000-0000-0000-000000000001'),
  (gen_random_uuid(), 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '2026-11-10', 'Rent', 1500000, 'bank', null);
insert into public.customer_receipts (id, org_id, outlet_id, device_id, business_date, kind, customer_phone, mode, amount_paise, by_name, created_at) values
  (gen_random_uuid(), 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'd0000000-0000-0000-0000-000000000001',
   '2026-11-10', 'due', '9876543210', 'cash', 5000, 'Cashier A1', '2026-11-10T08:00:00Z');
insert into public.running_orders (id, org_id, outlet_id, device_id, order_type, opened_by_name, opened_at) values
  ('01900000-0000-7000-8000-000000000002', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'd0000000-0000-0000-0000-000000000001', 'takeaway', 'Cashier A1', '2026-11-10T05:00:00Z');
insert into public.kots (id, org_id, outlet_id, order_id, device_id, device_code, business_date, kot_seq, items, version,
                         created_by_name, created_at, changes) values
  (gen_random_uuid(), 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   '01900000-0000-7000-8000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'T1', '2026-11-10', 1,
   '[{"key": "x", "qty": 1, "name": "Cold Coffee", "modifiers": []}]', 2, 'Cashier A1', '2026-11-10T05:00:00Z',
   '[{"at": "2026-11-10T05:05:00Z", "by": {"name": "Cashier A1"}, "reason": "Customer changed mind",
      "removed": [{"key": "y", "qty": 2, "name": "Masala Chai"}]}]');

create temp table r (who text, rep jsonb);
grant all on r to authenticated;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
insert into r select 'owner', public.report_extras('a1000000-0000-0000-0000-000000000000', '2026-11-10', '2026-11-10');
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
insert into r select 'owner-b', public.report_extras('a1000000-0000-0000-0000-000000000000', '2026-11-10', '2026-11-10');
reset role;

select is((select rep -> 'payments' from r where who = 'owner'),
  '{"cash": 14900, "upi": 14900, "card": 0, "due": 0, "advance": 0, "online": 0}'::jsonb, 'payment modes of paid bills only');
select is((select rep -> 'orderTypes' from r where who = 'owner'),
  '[{"type": "counter", "channel": null, "bills": 1, "salesPaise": 14900}, {"type": "takeaway", "channel": null, "bills": 1, "salesPaise": 14900}]'::jsonb,
  'bills by order type');
select is((select rep -> 'variants' from r where who = 'owner'),
  '[{"item": "Cold Coffee", "variant": "Large", "qty": 1, "netPaise": 14900}]'::jsonb, 'sizes sold');
select is((select rep -> 'counters' -> 0 from r where who = 'owner'),
  '{"outlet": "A One", "code": "T1", "label": "Counter", "personal": false, "bills": 2, "salesPaise": 29800, "voids": 1}'::jsonb,
  'each counter''s bills, sales and voids');
select is((select (rep -> 'expenses') - 'categories'::text from r where who = 'owner'),
  '{"totalPaise": 1530000, "fromDrawerPaise": 30000}'::jsonb, 'expenses, and how much came out of the drawer');
select is((select rep -> 'drawers' from r where who = 'owner'),
  '{"closed": 1, "open": 0, "openingPaise": 200000, "expectedPaise": 204900, "countedPaise": 204000}'::jsonb,
  'the cash position from the day close');
select is((select rep -> 'receipts' ->> 'duesPaise' from r where who = 'owner'), '5000', 'dues paid back');
select is((select (rep -> 'kotChanges' -> 0) - 'billNumber'::text from r where who = 'owner'),
  '{"at": "2026-11-10T05:05:00Z", "outlet": "A One", "kot": 1, "deviceCode": "T1", "by": "Cashier A1",
    "reason": "Customer changed mind", "cancelled": false, "items": "2 × Masala Chai", "qty": 2}'::jsonb,
  'items taken off a sent ticket, with who and why');
select is((select rep -> 'counters' from r where who = 'owner-b'), '[]'::jsonb, 'another business sees nothing');

select * from finish();
rollback;
