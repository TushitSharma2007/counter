-- Store staff work only at the central store: they buy (and the rate sets the cost), make
-- batches, send to outlets and read the store's stock, but never bill or see an outlet's stock.
-- The store may have a paired tablet whose roster has them; nobody bills there.
begin;
select plan(14);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a5', 'store@test.local');
insert into public.profiles (id, full_name) values
  ('a0000000-0000-0000-0000-00000000000a', 'Owner A'),
  ('a0000000-0000-0000-0000-0000000000a5', 'Sonu');
insert into public.orgs (id, name, slug) values ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a');
insert into public.outlets (id, org_id, name, code, is_store) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE', false),
  ('a1000000-0000-0000-0000-0000000000a9', 'a1000000-0000-0000-0000-000000000000', 'Central store', 'STORE', true);
insert into public.memberships (id, org_id, user_id, role, outlet_ids) values
  ('a2000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('a2000000-0000-0000-0000-0000000000a5', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a5', 'store', '{a1000000-0000-0000-0000-0000000000a9}');
insert into public.staff_pins (membership_id, pin_hash)
values ('a2000000-0000-0000-0000-0000000000a5', extensions.crypt('2468', extensions.gen_salt('bf', 4)));
insert into public.raw_materials (id, org_id, name, unit, cost_paise_per_unit) values
  ('a3000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'Cocoa', 'g', 50),
  ('a3000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000000', 'Cream', 'ml', 20);
insert into public.raw_materials (id, org_id, name, unit, batch_yield) values
  ('a3000000-0000-0000-0000-000000000009', 'a1000000-0000-0000-0000-000000000000', 'Chocolate ganache', 'g', 1000);
insert into public.recipe_lines (org_id, prepared_id, raw_material_id, qty) values
  ('a1000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000009', 'a3000000-0000-0000-0000-000000000001', 400),
  ('a1000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000009', 'a3000000-0000-0000-0000-000000000002', 800);

-- A tablet at the store; never an owner's own phone; never a bill.
select lives_ok($$insert into public.devices (id, org_id, outlet_id, code, label, kind, secret_hash) values
  ('d0000000-0000-0000-0000-000000000009', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a9',
   'T1', 'Store tablet', 'counter', encode(extensions.digest('secret-store', 'sha256'), 'hex'))$$,
  'a tablet can be paired to the store');
select throws_ok($$insert into public.devices (org_id, outlet_id, code, label, kind, user_id) values
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a9', 'T2', 'Phone', 'personal',
   'a0000000-0000-0000-0000-00000000000a')$$, '22023', null, 'but not an owner''s own phone');
select is(public.device_roster('d0000000-0000-0000-0000-000000000009', 'secret-store') -> 'staff' -> 0 ->> 'role', 'store',
  'store staff sign in on the store tablet');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a5"}', true);

-- Buys 2 kg of cocoa for Rs 1,200 and 2 L of cream for Rs 600: the rates set the cost.
select lives_ok($$select public.record_purchase('{"outletId":"a1000000-0000-0000-0000-0000000000a9","purchasedOn":"2026-12-15","lines":[{"materialId":"a3000000-0000-0000-0000-000000000001","qty":2000,"totalPaise":120000},{"materialId":"a3000000-0000-0000-0000-000000000002","qty":2000,"totalPaise":60000}]}')$$,
  'store staff record a purchase with its rates');
select is((select cost_paise_per_unit::numeric from public.raw_materials where name = 'Cocoa'), 60::numeric, 'Rs 1,200 for 2 kg: Rs 600 a kg');
select throws_ok($$select public.record_purchase('{"outletId":"a1000000-0000-0000-0000-0000000000a1","purchasedOn":"2026-12-15","lines":[{"materialId":"a3000000-0000-0000-0000-000000000001","qty":1,"totalPaise":1}]}')$$,
  '42501', null, 'not at an outlet');

-- Makes 1 kg of ganache: 400 g cocoa (Rs 240) + 800 ml cream (Rs 240) = Rs 480 a kg.
select lives_ok($$select public.record_production('{"outletId":"a1000000-0000-0000-0000-0000000000a9","materialId":"a3000000-0000-0000-0000-000000000009","qty":1000}')$$,
  'store staff record a batch, with how much it made');
select is((select cost_paise_per_unit::numeric from public.raw_materials where name = 'Chocolate ganache'), 48::numeric,
  'and its cost is worked out from what went in, for every outlet');

-- Sends 600 g to A One: on the way.
select lives_ok($$select public.transfer_stock('{"fromOutletId":"a1000000-0000-0000-0000-0000000000a9","toOutletId":"a1000000-0000-0000-0000-0000000000a1","lines":[{"materialId":"a3000000-0000-0000-0000-000000000009","qty":600}]}')$$,
  'store staff send to an outlet');
select is((select count(*)::int from public.stock_orders where status = 'sent'), 1, 'and see the dispatch');
select is((select qty::int from public.stock_levels where name = 'Chocolate ganache' and outlet_name = 'Central store'), 400,
  'they see the store''s stock');
select is((select count(*)::int from public.stock_movements where outlet_id = 'a1000000-0000-0000-0000-0000000000a1'), 0,
  'but not an outlet''s');

reset role;
select throws_ok($$insert into public.orders (id, org_id, outlet_id, device_id, financial_year, bill_seq, bill_number, business_date)
  values (gen_random_uuid(), 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a9',
          'd0000000-0000-0000-0000-000000000009', '2627', 1, 'STORE-T1/2627/000001', '2026-12-15')$$,
  '22023', null, 'nothing is billed at the store');

-- Store staff can only be put at the store.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select throws_ok($$select public.update_staff('{"membershipId":"a2000000-0000-0000-0000-0000000000a5","outletIds":["a1000000-0000-0000-0000-0000000000a1"]}')$$,
  '22023', null, 'store staff work only at the store');

select * from finish();
rollback;
