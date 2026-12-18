-- Outlet operations: lock an outlet (owner only; the counter hears it; late bills refused),
-- stock orders wait for the owner's approval, and the live pages show only what a reader may see.
begin;
select plan(14);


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

-- A store and a material, for stock orders.
insert into public.outlets (id, org_id, name, code, is_store) values
  ('a1000000-0000-0000-0000-0000000000a3', 'a1000000-0000-0000-0000-000000000000', 'Store', 'STR', true);

-- Locking: a manager can't; the owner can, and the counter's check says so.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a8"}', true);
select throws_ok($$select public.set_outlet_lock('a1000000-0000-0000-0000-0000000000a1', true, 'x')$$,
  '42501', 'Only the owner can lock an outlet.', 'a manager can''t lock an outlet');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select lives_ok($$select public.set_outlet_lock('a1000000-0000-0000-0000-0000000000a1', true, 'Water leak')$$,
  'the owner locks an outlet');
reset role;
set local role anon;
select is(public.counter_stock('a1000000-0000-0000-0000-0000000000a1', 'd0000000-0000-0000-0000-000000000001', 'secret-one') -> 'lock' ->> 'note',
  'Water leak', 'the counter hears the lock');
-- A bill made before the lock still syncs; one made well after is refused.
select lives_ok($$select public.upsert_order(pg_temp.bill('01900000-0000-7000-8000-000000000021', 'd0000000-0000-0000-0000-000000000001', 'T1', 1), 'secret-one')$$,
  'a bill made before the lock syncs');
select throws_ok(format($$select public.upsert_order(jsonb_set(pg_temp.bill('01900000-0000-7000-8000-000000000022', 'd0000000-0000-0000-0000-000000000001', 'T1', 2),
  '{createdAt}', %L), 'secret-one')$$, to_jsonb((now() + interval '1 hour')::text)),
  '42501', null, 'a bill made after the lock is refused');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select public.set_outlet_lock('a1000000-0000-0000-0000-0000000000a1', false);
reset role;
select is((select locked_at from public.outlets where id = 'a1000000-0000-0000-0000-0000000000a1'), null, 'unlocked');

-- Approval: an order placed by someone else waits; the store can't send it until the owner approves.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a8"}', true);
select set_config('counter.stock_request', 'yes', true);
insert into public.stock_orders (id, org_id, number, outlet_id, from_outlet_id, placed_by_name)
values ('a5000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 1,
        'a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-0000000000a3', 'Manager A1');
select is((select approved_at from public.stock_orders where id = 'a5000000-0000-0000-0000-000000000001'), null, 'a manager''s order waits');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select set_config('counter.stock_request', 'yes', true);
insert into public.stock_orders (org_id, number, outlet_id, from_outlet_id, placed_by_name)
values ('a1000000-0000-0000-0000-000000000000', 2, 'a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-0000000000a3', 'Owner A');
select isnt((select approved_at from public.stock_orders where number = 2 and org_id = 'a1000000-0000-0000-0000-000000000000'), null, 'the owner''s own order is approved at once');
select throws_ok($$update public.stock_orders set status = 'sent' where id = 'a5000000-0000-0000-0000-000000000001'$$,
  '42501', 'Order 1 is waiting for the owner''s approval.', 'it can''t be sent before approval');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a8"}', true);
select throws_ok($$select public.approve_stock_order('a5000000-0000-0000-0000-000000000001', true)$$,
  '42501', 'Only the owner approves stock orders.', 'a manager can''t approve');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select public.approve_stock_order('a5000000-0000-0000-0000-000000000001', true);
reset role;
select lives_ok($$update public.stock_orders set status = 'sent' where id = 'a5000000-0000-0000-0000-000000000001'$$, 'approved, it can be sent');

-- Who sees what on the live pages.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select is(jsonb_array_length(public.outlet_status('a1000000-0000-0000-0000-000000000000') -> 'outlets'), 2,
  'the owner sees both outlets, the store left out');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a9"}', true);
select is(public.outlet_status('a1000000-0000-0000-0000-000000000000') -> 'outlets' -> 0 ->> 'name', 'A Two',
  'a manager sees only their outlet');
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select is(public.activity_log('a1000000-0000-0000-0000-000000000000'), '[]'::jsonb, 'another business sees no activity');
reset role;

select * from finish();
rollback;
