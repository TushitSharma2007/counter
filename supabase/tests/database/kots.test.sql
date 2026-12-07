-- KOTs and running orders: only real devices at the outlet send them, sending twice is harmless,
-- newer counter versions win, the kitchen's progress is kept apart, a paid bill closes the order,
-- changes are audited, and staff see only their own outlets (tenant B sees nothing).
begin;
select plan(23);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a1', 'cashier-a1@test.local'),
  ('a0000000-0000-0000-0000-0000000000a2', 'kitchen-a2@test.local'),
  ('b0000000-0000-0000-0000-00000000000b', 'owner-b@test.local');
insert into public.profiles (id, full_name) values
  ('a0000000-0000-0000-0000-00000000000a', 'Owner A'),
  ('a0000000-0000-0000-0000-0000000000a1', 'Cashier A1'),
  ('a0000000-0000-0000-0000-0000000000a2', 'Kitchen A2'),
  ('b0000000-0000-0000-0000-00000000000b', 'Owner B');
insert into public.orgs (id, name, slug) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a'),
  ('b1000000-0000-0000-0000-000000000000', 'Org B', 'org-b');
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE'),
  ('a1000000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000000', 'A Two', 'ATWO');
insert into public.memberships (id, org_id, user_id, role, outlet_ids) values
  ('a2000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('a2000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a1', 'cashier', '{a1000000-0000-0000-0000-0000000000a1}'),
  ('a2000000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a2', 'kitchen', '{a1000000-0000-0000-0000-0000000000a2}'),
  ('b2000000-0000-0000-0000-00000000000b', 'b1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-00000000000b', 'owner', '{}');
insert into public.devices (id, org_id, outlet_id, code, label, kind, secret_hash) values
  ('d0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T1', 'Counter', 'counter', encode(extensions.digest('secret-one', 'sha256'), 'hex')),
  ('d0000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T2', 'Second counter', 'counter', encode(extensions.digest('secret-two', 'sha256'), 'hex')),
  ('d0000000-0000-0000-0000-000000000009', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a2',
   'T1', 'A Two counter', 'counter', encode(extensions.digest('secret-nine', 'sha256'), 'hex'));

-- A running order snapshot as @repo/pos-core and the outbox build it: two Veg Puffs on one KOT.
-- Order ...0001 gets KOT 1 (id ...c1), order ...0002 gets KOT 2 (id ...c2).
create function pg_temp.s(p_order text, p_status text default 'open', p_rev int default 1,
                          p_version int default 1, p_qty int default 2, p_changes jsonb default '[]',
                          p_cancelled boolean default false, p_device text default 'd0000000-0000-0000-0000-000000000001')
returns jsonb language sql as $$
  select jsonb_build_object(
    'deviceId', p_device,
    'order', jsonb_build_object(
      'id', p_order, 'outletId', 'a1000000-0000-0000-0000-0000000000a1',
      'deviceId', 'd0000000-0000-0000-0000-000000000001', 'orderType', 'dine_in', 'table', '4',
      'customerPhone', null, 'openedAt', '2026-12-07T06:00:00Z',
      'openedBy', jsonb_build_object('membershipId', 'a2000000-0000-0000-0000-0000000000a1', 'name', 'Cashier A1'),
      'status', p_status, 'cancelReason', case when p_status = 'cancelled' then 'Customer left' end, 'rev', p_rev),
    'kots', jsonb_build_array(jsonb_build_object(
      'id', '01930000-0000-7000-8000-0000000000c' || right(p_order, 1), 'orderId', p_order,
      'deviceId', 'd0000000-0000-0000-0000-000000000001', 'deviceCode', 'T1',
      'outletId', 'a1000000-0000-0000-0000-0000000000a1', 'businessDate', '2026-12-07',
      'seq', right(p_order, 1)::int, 'createdAt', '2026-12-07T06:00:00Z',
      'createdBy', jsonb_build_object('membershipId', 'a2000000-0000-0000-0000-0000000000a1', 'name', 'Cashier A1'),
      'items', jsonb_build_array(jsonb_build_object('key', 'puff||', 'itemId', 'puff', 'name', 'Veg Puff',
        'modifiers', '[]'::jsonb, 'unitPaise', 3900, 'taxRateBp', 500, 'qty', p_qty)),
      'version', p_version, 'cancelled', p_cancelled, 'changes', p_changes, 'kitchenStatus', 'new'))
  );
$$;
grant execute on function pg_temp.s to anon, authenticated;

-- A counter tablet sends a running order ---------------------------------------------------------
set local role anon;
select is(public.save_running_order(pg_temp.s('01930000-0000-7000-8000-000000000001'), 'secret-one') ->> 'status',
  'open', 'a counter tablet sends a running order and its KOT with its own key');
select is(public.save_running_order(pg_temp.s('01930000-0000-7000-8000-000000000001'), 'secret-one') ->> 'status',
  'open', 'sending the same snapshot again is harmless');
select throws_ok($$select public.save_running_order(pg_temp.s('01930000-0000-7000-8000-000000000001'), 'wrong')$$,
  '28000', null, 'a wrong device key is refused');
select throws_ok($$select public.save_running_order(pg_temp.s('01930000-0000-7000-8000-000000000001', p_device => 'd0000000-0000-0000-0000-000000000009'), 'secret-nine')$$,
  '22023', null, 'a device at another outlet can''t send this outlet''s orders');

-- The kitchen sees it and moves it along ------------------------------------------------------
select is(jsonb_array_length(public.outlet_live('a1000000-0000-0000-0000-0000000000a1', 'd0000000-0000-0000-0000-000000000002', 'secret-two')),
  1, 'another counter at the outlet sees the running order');
select is(public.outlet_live('a1000000-0000-0000-0000-0000000000a1', 'd0000000-0000-0000-0000-000000000002', 'secret-two') -> 0 -> 'kots' -> 0 ->> 'seq',
  '1', 'with its KOT');
select throws_ok($$select public.outlet_live('a1000000-0000-0000-0000-0000000000a1', 'd0000000-0000-0000-0000-000000000009', 'secret-nine')$$,
  '42501', null, 'a device at another outlet can''t read it');
select is(public.set_kot_status('{"kotId":"01930000-0000-7000-8000-0000000000c1","status":"ready","deviceId":"d0000000-0000-0000-0000-000000000002"}', 'secret-two') ->> 'status',
  'ready', 'a counter marks the KOT ready');

reset role;
select ok((select preparing_at is not null and ready_at is not null and served_at is null
           from public.kots where id = '01930000-0000-7000-8000-0000000000c1'),
  'skipping a step fills in the times up to it');

-- Counter changes after the kitchen made it ---------------------------------------------------
set local role anon;
select public.save_running_order(pg_temp.s('01930000-0000-7000-8000-000000000001', p_version => 2, p_qty => 1,
  p_changes => '[{"at":"2026-12-07T06:10:00Z","by":{"membershipId":"a2000000-0000-0000-0000-0000000000a1","name":"Cashier A1"},"reason":"Customer changed mind","removed":[{"key":"puff||","name":"Veg Puff","qty":1}]}]'),
  'secret-one');
reset role;
select is((select (items -> 0 ->> 'qty')::int from public.kots where id = '01930000-0000-7000-8000-0000000000c1'),
  1, 'a newer version from the counter changes the ticket');
select is((select kitchen_status::text from public.kots where id = '01930000-0000-7000-8000-0000000000c1'),
  'ready', 'without touching the kitchen''s progress');
select is((select (details ->> 'unapproved')::boolean from public.audit_log where org_id = 'a1000000-0000-0000-0000-000000000000' and action = 'kot.edit'),
  true, 'taking off something already made without a manager is flagged in the audit log');

set local role anon;
select public.save_running_order(pg_temp.s('01930000-0000-7000-8000-000000000001'), 'secret-one');
reset role;
select is((select version from public.kots where id = '01930000-0000-7000-8000-0000000000c1'),
  2, 'an older version arriving late is ignored');

-- Staff read only their outlets; another business sees nothing --------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select is((select count(*)::int from public.kots), 1, 'the cashier at the outlet reads its KOTs');
select is(public.set_kot_status('{"kotId":"01930000-0000-7000-8000-0000000000c1","status":"served"}') ->> 'status',
  'served', 'and, signed in, moves them along');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a2"}', true);
select is((select count(*)::int from public.running_orders), 0, 'kitchen staff at another outlet don''t see them');
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select is((select count(*)::int from public.kots), 0, 'another business sees no KOTs');
select throws_ok($$select public.set_kot_status('{"kotId":"01930000-0000-7000-8000-0000000000c1","status":"new"}')$$,
  '42501', null, 'and can''t move them');
reset role;

-- A paid bill closes it; a cancelled order is audited ----------------------------------------
insert into public.orders (id, org_id, outlet_id, device_id, financial_year, bill_seq, bill_number,
  business_date, order_type, billed_by_name, gst_scheme, prices_include_tax, tax_rounding,
  item_total_paise, taxable_paise, cgst_paise, sgst_paise, round_off_paise, total_paise, created_at)
values ('01930000-0000-7000-8000-000000000001', 'a1000000-0000-0000-0000-000000000000',
  'a1000000-0000-0000-0000-0000000000a1', 'd0000000-0000-0000-0000-000000000002', '2627', 1,
  'AONE-T2/2627/000001', '2026-12-07', 'dine_in', 'Cashier A1', 'regular', true, 'bill',
  3900, 3714, 93, 93, 0, 3900, now());
select is((select status from public.running_orders where id = '01930000-0000-7000-8000-000000000001'),
  'billed', 'paying the bill closes the running order');

set local role anon;
select public.save_running_order(pg_temp.s('01930000-0000-7000-8000-000000000001', p_rev => 5), 'secret-one');
reset role;
select is((select status from public.running_orders where id = '01930000-0000-7000-8000-000000000001'),
  'billed', 'a late snapshot can''t reopen a billed order');

set local role anon;
select public.save_running_order(pg_temp.s('01930000-0000-7000-8000-000000000002'), 'secret-one');
select is(public.save_running_order(pg_temp.s('01930000-0000-7000-8000-000000000002', 'cancelled', 2, 2,
  p_cancelled => true,
  p_changes => '[{"at":"2026-12-07T06:20:00Z","by":{"membershipId":null,"name":"Cashier A1"},"reason":"Customer left","removed":[{"key":"puff||","name":"Veg Puff","qty":2}]}]'),
  'secret-one') ->> 'status', 'cancelled', 'a running order can be cancelled');
reset role;
select is((select count(*)::int from public.audit_log where org_id = 'a1000000-0000-0000-0000-000000000000' and action in ('kot.cancel', 'order.cancel_running')),
  2, 'cancelling the order and its KOT is in the audit log');

set local role anon;
select is(public.device_last_kot_seq('d0000000-0000-0000-0000-000000000001', '2026-12-07', 'secret-one'),
  2, 'a wiped tablet can pick up its KOT numbers');

select * from finish();
rollback;
