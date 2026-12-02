-- Billing extras: discounts, notes and tables are saved; a discount over 10% goes in the audit
-- log, marked approved when a manager approved it and flagged when nobody did.
begin;
select plan(7);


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

-- ₹149 coffee with "less sugar", ₹14 off by the cashier (under 10%): no audit needed.
set local role anon;
select is(public.upsert_order(
  jsonb_set(jsonb_set(jsonb_set(pg_temp.bill('01900000-0000-7000-8000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'T1', 1, 14900, 13500),
    '{totals,discountPaise}', '1400'), '{totals,totalPaise}', '13500'),
    '{lines,0,note}', '"Less sugar"')
  || jsonb_build_object('orderType', 'dine_in', 'table', '4',
       'billDiscount', jsonb_build_object('discount', jsonb_build_object('kind', 'amount', 'paise', 1400), 'reason', 'Regular')),
  'secret-one') ->> 'status', 'saved', 'a discounted bill is saved');

-- ₹50 off by the cashier, approved by A One's manager.
select is(public.upsert_order(
  jsonb_set(jsonb_set(pg_temp.bill('01900000-0000-7000-8000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'T1', 2, 14900, 9900),
    '{totals,discountPaise}', '5000'), '{totals,totalPaise}', '9900')
  || jsonb_build_object('billDiscount', jsonb_build_object('discount', jsonb_build_object('kind', 'amount', 'paise', 5000), 'reason', 'Staff'),
       'discountApprovedBy', jsonb_build_object('membershipId', 'a2000000-0000-0000-0000-0000000000a8', 'name', 'Manager A1')),
  'secret-one') ->> 'status', 'saved', 'a big discount approved by the manager is saved');

-- ₹50 off by the cashier with nobody approving: still saved (it's printed and paid), but flagged.
select is(public.upsert_order(
  jsonb_set(jsonb_set(pg_temp.bill('01900000-0000-7000-8000-000000000003', 'd0000000-0000-0000-0000-000000000001', 'T1', 3, 14900, 9900),
    '{totals,discountPaise}', '5000'), '{totals,totalPaise}', '9900'),
  'secret-one') ->> 'status', 'saved', 'an unapproved big discount is still saved');

select throws_ok($$select public.upsert_order(
  jsonb_set(pg_temp.bill('01900000-0000-7000-8000-000000000004', 'd0000000-0000-0000-0000-000000000001', 'T1', 4),
    '{totals,discountPaise}', '20000'), 'secret-one')$$,
  '22023', null, 'a discount can''t be more than the bill');
reset role;

select is((select table_label || ' / ' || discount_reason || ' / ' || (select note from public.order_items i where i.order_id = o.id)
           from public.orders o where id = '01900000-0000-7000-8000-000000000001'),
  '4 / Regular / Less sugar', 'table, reason and the item note are kept');
select is((select string_agg((details ->> 'approved'), ',' order by details ->> 'billNumber') from public.audit_log
           where action = 'order.discount' and entity_id in ('01900000-0000-7000-8000-000000000002', '01900000-0000-7000-8000-000000000003')),
  'true,false', 'big discounts are in the audit log: approved, and flagged');
select is((select count(*) from public.audit_log where entity_id = '01900000-0000-7000-8000-000000000001'),
  0::bigint, 'small discounts don''t clutter the audit log');

select * from finish();
rollback;
