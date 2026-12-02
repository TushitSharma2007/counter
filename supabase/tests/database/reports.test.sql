-- Reports: a range adds up exactly, discounts reduce item sales by their share, GST is split by
-- rate, voids are listed apart, and another business sees nothing.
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

-- Day 1: ₹149 cash. Day 2: ₹149 with ₹49 off (bill discount), and one voided ₹149.
set local role anon;
select public.upsert_order(pg_temp.bill('01900000-0000-7000-8000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'T1', 1), 'secret-one');
select public.upsert_order(
  jsonb_set(jsonb_set(jsonb_set(jsonb_set(pg_temp.bill('01900000-0000-7000-8000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'T1', 2, 14900, 10000),
    '{totals,discountPaise}', '4900'), '{totals,totalPaise}', '10000'), '{businessDate}', '"2026-11-11"'),
    '{totals,cgstPaise}', '238')
  || jsonb_build_object('billDiscount', jsonb_build_object('discount', jsonb_build_object('kind', 'amount', 'paise', 4900), 'reason', 'Complaint'),
       'discountApprovedBy', jsonb_build_object('membershipId', 'a2000000-0000-0000-0000-0000000000a8', 'name', 'Manager A1')),
  'secret-one');
select public.upsert_order(jsonb_set(pg_temp.bill('01900000-0000-7000-8000-000000000003', 'd0000000-0000-0000-0000-000000000001', 'T1', 3),
  '{businessDate}', '"2026-11-11"'), 'secret-one');
select public.void_order(jsonb_build_object('orderId', '01900000-0000-7000-8000-000000000003',
  'deviceId', 'd0000000-0000-0000-0000-000000000001', 'reason', 'Customer cancelled',
  'approvedBy', 'a2000000-0000-0000-0000-0000000000a8'), 'secret-one');
reset role;

create temp table r (who text, rep jsonb);
grant all on r to authenticated;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
insert into r select 'owner', public.sales_report('a1000000-0000-0000-0000-000000000000', '2026-11-10', '2026-11-11');
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
insert into r select 'owner-b', public.sales_report('a1000000-0000-0000-0000-000000000000', '2026-11-10', '2026-11-11');
reset role;

select is((select rep -> 'summary' ->> 'salesPaise' || '/' || (rep -> 'summary' ->> 'bills') from r where who = 'owner'),
  '24900/2', 'two paid bills, ₹249');
select is((select (rep -> 'summary' ->> 'discountPaise')::int from r where who = 'owner'), 4900, 'discounts add up');
select is((select jsonb_array_length(rep -> 'days') from r where who = 'owner'), 2, 'one row per day');
select is((select rep -> 'items' -> 0 ->> 'netPaise' || '/' || (rep -> 'items' -> 0 ->> 'grossPaise') || '/' || (rep -> 'items' -> 0 ->> 'qty') from r where who = 'owner'),
  '24900/29800/2', 'item sales are net of the bill discount');
select is((select rep -> 'gst' -> 0 ->> 'rateBp' from r where who = 'owner'), '500', 'GST split by rate');
select matches((select (rep -> 'gst' -> 0 ->> 'cgstPaise') || '/' || (rep -> 'gst' -> 0 ->> 'sgstPaise') from r where who = 'owner'),
  '^[0-9]+/[0-9]+$', 'CGST and SGST are whole paise');
select is((select rep -> 'discounts' -> 0 ->> 'reason' || '/' || (rep -> 'discounts' -> 0 ->> 'approvedBy') from r where who = 'owner'),
  'Complaint/Manager A1', 'discounted bills listed with reason and approver');
select is((select rep -> 'voids' -> 0 ->> 'reason' from r where who = 'owner'), 'Customer cancelled', 'voids listed apart');
select is((select (rep -> 'summary' ->> 'bills')::int from r where who = 'owner-b'), 0, 'another business sees nothing');

select * from finish();
rollback;
