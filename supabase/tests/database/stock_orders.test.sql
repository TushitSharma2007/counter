-- The central store never bills and stays off every list of outlets; stock orders move stock when
-- the store sends (and the outlet accepts) or the vendor delivers, once each, and only the people
-- at either end see them. Short on arrival is the store's loss; less than 30% left of what the
-- store last sent shows as running low at both ends.
begin;
select plan(45);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a1', 'manager-a1@test.local'),
  ('a0000000-0000-0000-0000-0000000000a2', 'manager-a2@test.local'),
  ('a0000000-0000-0000-0000-0000000000a3', 'storekeeper@test.local'),
  ('a0000000-0000-0000-0000-0000000000a4', 'cashier@test.local'),
  ('b0000000-0000-0000-0000-00000000000b', 'owner-b@test.local');
insert into public.profiles (id, full_name) select id, email from auth.users where email like '%@test.local';
insert into public.orgs (id, name, slug) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a'),
  ('b1000000-0000-0000-0000-000000000000', 'Org B', 'org-b');
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE'),
  ('a1000000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000000', 'A Two', 'ATWO');
insert into public.memberships (org_id, user_id, role, outlet_ids) values
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a1', 'manager', '{a1000000-0000-0000-0000-0000000000a1}'),
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a2', 'manager', '{a1000000-0000-0000-0000-0000000000a2}'),
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a3', 'manager', '{a1000000-0000-0000-0000-0000000000a9}'),
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a4', 'cashier', '{a1000000-0000-0000-0000-0000000000a1}'),
  ('b1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-00000000000b', 'owner', '{}');
insert into public.raw_materials (id, org_id, name, unit, low_stock_at, cost_paise_per_unit) values
  ('a3000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'Beans', 'g', 1000, 120),
  ('a3000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000000', 'Milk', 'ml', 0, 6);
insert into public.vendors (id, org_id, name) values
  ('a4000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'Dairy'),
  ('b4000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000000', 'Their dairy');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select lives_ok($$insert into public.outlets (id, org_id, name, code, is_store) values ('a1000000-0000-0000-0000-0000000000a9', 'a1000000-0000-0000-0000-000000000000', 'Central store', 'STORE', true)$$, 'the owner adds a central store');
select throws_ok($$insert into public.outlets (org_id, name, code, is_store) values ('a1000000-0000-0000-0000-000000000000', 'Another', 'STOR2', true)$$, '23505', null, 'only one');
select throws_ok($$select public.ensure_personal_device('a1000000-0000-0000-0000-0000000000a9', 'Phone')$$, '22023', null, 'nobody bills at the store');
select throws_ok($$update public.outlets set is_store = true where code = 'AONE'$$, '22023', null, 'an outlet can''t become a store');
select is(jsonb_array_length(public.sales_summary('a1000000-0000-0000-0000-000000000000', current_date) -> 'outlets'), 2, 'the dashboard lists only outlets that sell');
select is(jsonb_array_length(public.sales_report('a1000000-0000-0000-0000-000000000000', current_date, current_date) -> 'outlets'), 2, 'and so do reports');

-- Stock: 10 kg at the store. A One wasted 1,400 g today.
select public.record_purchase('{"outletId":"a1000000-0000-0000-0000-0000000000a9","purchasedOn":"2026-12-01","lines":[{"materialId":"a3000000-0000-0000-0000-000000000001","qty":10000,"totalPaise":1200000}]}');
select public.record_stock('{"outletId":"a1000000-0000-0000-0000-0000000000a1","kind":"opening","lines":[{"materialId":"a3000000-0000-0000-0000-000000000001","qty":2000}]}');
select public.record_stock('{"outletId":"a1000000-0000-0000-0000-0000000000a1","kind":"wastage","reason":"Spilled","lines":[{"materialId":"a3000000-0000-0000-0000-000000000001","qty":1400}]}');
select is(public.stock_needs('a1000000-0000-0000-0000-0000000000a1') -> 0 ->> 'qty', '600.000', 'needs: what is there');
select is((public.stock_needs('a1000000-0000-0000-0000-0000000000a1') -> 0 ->> 'dailyUse')::numeric, 1400::numeric, 'and how fast it goes, over the days it has been used');

-- A One's manager orders from the store.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
create temp table o1 as select public.place_stock_order('{"outletId":"a1000000-0000-0000-0000-0000000000a1","fromOutletId":"a1000000-0000-0000-0000-0000000000a9","lines":[{"materialId":"a3000000-0000-0000-0000-000000000001","qty":5000},{"materialId":"a3000000-0000-0000-0000-000000000002","qty":1000}]}') as r;
select is((select (r ->> 'number')::int from o1), 1, 'the first order is number 1');
select is((public.stock_needs('a1000000-0000-0000-0000-0000000000a1') -> 0 ->> 'onOrder')::numeric, 5000::numeric, 'and counts as on order');
select throws_ok($$select public.place_stock_order('{"outletId":"a1000000-0000-0000-0000-0000000000a2","fromOutletId":"a1000000-0000-0000-0000-0000000000a9","lines":[{"materialId":"a3000000-0000-0000-0000-000000000001","qty":1}]}')$$, '42501', null, 'not for an outlet they don''t run');
select throws_ok($$select public.place_stock_order('{"outletId":"a1000000-0000-0000-0000-0000000000a1","fromOutletId":"a1000000-0000-0000-0000-0000000000a2","lines":[{"materialId":"a3000000-0000-0000-0000-000000000001","qty":1}]}')$$, '22023', null, 'nor from another outlet');
select throws_ok(format($$select public.send_stock_order('{"orderId":"%s","lines":[{"materialId":"a3000000-0000-0000-0000-000000000001","qty":5000}]}')$$, (select r ->> 'id' from o1)), '42501', null, 'the outlet can''t send it to itself');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a2"}', true);
select is((select count(*) from public.stock_orders), 0::bigint, 'another outlet''s manager doesn''t see it');
select is((select count(*) from public.stock_order_lines), 0::bigint, 'or its lines');

-- The owner approves it (orders placed by anyone else wait for the owner).
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select public.approve_stock_order((select (r ->> 'id')::uuid from o1), true);

-- The storekeeper sends 4 kg of the 5, and no milk.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a3"}', true);
select is((select count(*) from public.stock_orders), 1::bigint, 'the storekeeper sees it');
select lives_ok(format($$select public.send_stock_order('{"orderId":"%s","lines":[{"materialId":"a3000000-0000-0000-0000-000000000001","qty":4000}]}')$$, (select r ->> 'id' from o1)), 'and sends what there is');
select throws_ok(format($$select public.send_stock_order('{"orderId":"%s","lines":[{"materialId":"a3000000-0000-0000-0000-000000000001","qty":4000}]}')$$, (select r ->> 'id' from o1)), '22023', null, 'once');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select is((select array_agg(qty::int order by outlet_name) from public.stock_levels where name = 'Beans'), array[600, 0, 6000], 'it left the store and is on the way');
select is((select status from public.stock_orders), 'sent', 'the order is on the way');
select is((public.stock_needs('a1000000-0000-0000-0000-0000000000a1') -> 0 ->> 'onOrder')::numeric, 4000::numeric, 'what is on the way counts as on order');
select is(jsonb_array_length(public.counter_stock('a1000000-0000-0000-0000-0000000000a1') -> 'incoming'), 1, 'the outlet sees it coming');

-- Only A One accepts it: 3,500 g came, so 500 g were short.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a2"}', true);
select throws_ok(format($$select public.accept_stock_order('{"orderId":"%s","lines":[]}')$$, (select r ->> 'id' from o1)), '42501', null, 'another outlet can''t accept it');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select lives_ok(format($$select public.accept_stock_order('{"orderId":"%s","lines":[{"materialId":"a3000000-0000-0000-0000-000000000001","qty":3500}],"by":{"name":"Ravi"}}')$$, (select r ->> 'id' from o1)), 'the outlet accepts what came');
select throws_ok(format($$select public.accept_stock_order('{"orderId":"%s","lines":[]}')$$, (select r ->> 'id' from o1)), '22023', null, 'once');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select is((select array_agg(qty::int order by outlet_name) from public.stock_levels where name = 'Beans'), array[4100, 0, 6000], 'what came is at the outlet');
select is((select array_agg(sent_qty::int || '/' || got_qty::int order by qty desc) from public.stock_order_lines), array['4000/3500', '0/0'], 'the order says what was sent and what came');
select is((select reason || ' ' || qty::int from public.stock_movements where kind = 'wastage' and outlet_id = 'a1000000-0000-0000-0000-0000000000a9'), 'Short at A One, order 1 -500', 'the short 500 g is the store''s loss');
select is((select accepted_by_name from public.stock_orders where number = 1), 'Ravi', 'with who accepted it');

-- Running low: under 30% of the 3,500 g sent.
select is(jsonb_array_length(public.counter_stock('a1000000-0000-0000-0000-0000000000a1') -> 'runningLow'), 0, 'plenty left: no alert');
select public.record_stock('{"outletId":"a1000000-0000-0000-0000-0000000000a1","kind":"wastage","reason":"Spilled","lines":[{"materialId":"a3000000-0000-0000-0000-000000000001","qty":3100}]}');
select is(public.counter_stock('a1000000-0000-0000-0000-0000000000a1') -> 'runningLow' -> 0 ->> 'leftQty', '1000.000', '1,000 g of 3,500 left: the counter is told');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a3"}', true);
select is(public.store_running_low('a1000000-0000-0000-0000-0000000000a9') -> 0 ->> 'outletName', 'A One', 'and so is the store');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select throws_ok($$select public.store_running_low('a1000000-0000-0000-0000-0000000000a9')$$, '42501', null, 'an outlet manager doesn''t run the store');

-- A vendor order for the outlet, received as a purchase.
create temp table o2 as select public.place_stock_order('{"outletId":"a1000000-0000-0000-0000-0000000000a1","vendorId":"a4000000-0000-0000-0000-000000000001","lines":[{"materialId":"a3000000-0000-0000-0000-000000000002","qty":10000}]}') as r;
select is((select (r ->> 'number')::int from o2), 2, 'the next order is number 2');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select public.approve_stock_order((select (r ->> 'id')::uuid from o2), true);
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select lives_ok(format($$select public.receive_stock_order('{"orderId":"%s","purchase":{"outletId":"a1000000-0000-0000-0000-0000000000a2","vendorId":"a4000000-0000-0000-0000-000000000001","purchasedOn":"2026-12-10","lines":[{"materialId":"a3000000-0000-0000-0000-000000000002","qty":9000,"totalPaise":54000}]}}')$$, (select r ->> 'id' from o2)), 'the vendor delivers');
select is((select qty::int from public.stock_levels where name = 'Milk' and outlet_name = 'A One'), 9000, 'into the outlet that ordered, whatever the form said');
select throws_ok($$select public.place_stock_order('{"outletId":"a1000000-0000-0000-0000-0000000000a1","vendorId":"b4000000-0000-0000-0000-000000000001","lines":[{"materialId":"a3000000-0000-0000-0000-000000000002","qty":1}]}')$$, '23503', null, 'another business''s vendor is refused');

-- Called off.
create temp table o3 as select public.place_stock_order('{"outletId":"a1000000-0000-0000-0000-0000000000a1","vendorId":"a4000000-0000-0000-0000-000000000001","lines":[{"materialId":"a3000000-0000-0000-0000-000000000002","qty":1}]}') as r;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a2"}', true);
select throws_ok(format($$select public.cancel_stock_order('%s')$$, (select r ->> 'id' from o3)), '42501', null, 'a stranger to the order can''t cancel it');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select lives_ok(format($$select public.cancel_stock_order('%s')$$, (select r ->> 'id' from o3)), 'its outlet can');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a4"}', true);
select is((select count(*) from public.stock_orders), 0::bigint, 'cashiers see no orders');
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select is((select count(*) from public.stock_orders), 0::bigint, 'nor does another business');

-- A plain move from the store is a dispatch too, accepted on the counter with its key.
reset role;
insert into public.devices (id, org_id, outlet_id, code, label, kind, secret_hash) values
  ('d0000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a2',
   'T1', 'Counter', 'counter', encode(extensions.digest('secret-two', 'sha256'), 'hex'));
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a3"}', true);
select public.transfer_stock('{"fromOutletId":"a1000000-0000-0000-0000-0000000000a9","toOutletId":"a1000000-0000-0000-0000-0000000000a2","lines":[{"materialId":"a3000000-0000-0000-0000-000000000001","qty":1000}]}');
select is((select status from public.stock_orders where outlet_id = 'a1000000-0000-0000-0000-0000000000a2'), 'sent', 'a move from the store waits for the outlet');
set local role anon;
select is(public.counter_stock('a1000000-0000-0000-0000-0000000000a2', 'd0000000-0000-0000-0000-000000000002', 'secret-two') -> 'incoming' -> 0 -> 'lines' -> 0 ->> 'qty', '1000.000', 'the counter sees it with its key');
select lives_ok(format($$select public.accept_stock_order('{"orderId":"%s","lines":[]}', 'd0000000-0000-0000-0000-000000000002', 'secret-two')$$, public.counter_stock('a1000000-0000-0000-0000-0000000000a2', 'd0000000-0000-0000-0000-000000000002', 'secret-two') -> 'incoming' -> 0 ->> 'id'), 'and accepts it as sent');
reset role;
select is((select qty::int from public.stock_levels where name = 'Beans' and outlet_name = 'A Two'), 1000, 'it is at A Two');

select * from finish();
rollback;
