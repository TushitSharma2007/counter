-- Inventory: bills take recipe stock out (a size's own recipe, add-ons on top), voids put it
-- back, purchases set the cost, wastage / counts / transfers move stock, only owners and the
-- outlet's managers change it, and profit and loss counts the cost of items sold.
begin;
select plan(16);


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

-- Menu (as the database owner): Latte with a Large size and an extra-shot add-on.
insert into public.categories (id, org_id, name) values
  ('c0000000-0000-0000-0000-0000000000c1', 'a1000000-0000-0000-0000-000000000000', 'Coffee');
insert into public.items (id, org_id, category_id, name, code, price_paise, tax_rate_bp, food) values
  ('c0000000-0000-0000-0000-0000000000f1', 'a1000000-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-0000000000c1',
   'Latte', 'LAT', 14900, 500, 'veg');
insert into public.item_variants (id, org_id, item_id, name, price_paise) values
  ('c0000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-0000000000f1', 'Large', 17900);
insert into public.modifier_groups (id, org_id, name) values
  ('c0000000-0000-0000-0000-0000000000b1', 'a1000000-0000-0000-0000-000000000000', 'Extras');
insert into public.modifiers (id, org_id, group_id, name, price_paise) values
  ('c0000000-0000-0000-0000-0000000000d1', 'a1000000-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-0000000000b1', 'Extra shot', 4000);

-- A bill line for the Latte (size and add-ons optional).
create function pg_temp.latte(p_id text, p_seq int, p_variant text default null, p_mods jsonb default '[]')
returns jsonb language sql as $$
  select jsonb_set(jsonb_set(jsonb_set(pg_temp.bill(p_id, 'd0000000-0000-0000-0000-000000000001', 'T1', p_seq),
    '{lines,0,itemId}', '"c0000000-0000-0000-0000-0000000000f1"'),
    '{lines,0,variantName}', coalesce(to_jsonb(p_variant), 'null'::jsonb)),
    '{lines,0,modifiers}', p_mods);
$$;
grant execute on function pg_temp.latte to anon, authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
insert into public.raw_materials (id, org_id, name, unit) values
  ('e0000000-0000-0000-0000-0000000000b1', 'a1000000-0000-0000-0000-000000000000', 'Coffee beans', 'g'),
  ('e0000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'Milk', 'ml');
insert into public.recipe_lines (org_id, item_id, variant_id, modifier_id, raw_material_id, qty) values
  ('a1000000-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-0000000000f1', null, null, 'e0000000-0000-0000-0000-0000000000b1', 18),
  ('a1000000-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-0000000000f1', null, null, 'e0000000-0000-0000-0000-0000000000a1', 200),
  ('a1000000-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-0000000000f1', 'c0000000-0000-0000-0000-0000000000a1', null, 'e0000000-0000-0000-0000-0000000000b1', 18),
  ('a1000000-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-0000000000f1', 'c0000000-0000-0000-0000-0000000000a1', null, 'e0000000-0000-0000-0000-0000000000a1', 300),
  ('a1000000-0000-0000-0000-000000000000', null, null, 'c0000000-0000-0000-0000-0000000000d1', 'e0000000-0000-0000-0000-0000000000b1', 9);

-- 1 kg beans for Rs 1,200 and 10 L milk for Rs 600 at A One.
select isnt(public.record_purchase(jsonb_build_object('outletId', 'a1000000-0000-0000-0000-0000000000a1',
  'purchasedOn', '2026-11-10', 'invoiceRef', 'INV-42', 'lines', jsonb_build_array(
    jsonb_build_object('materialId', 'e0000000-0000-0000-0000-0000000000b1', 'qty', 1000, 'totalPaise', 120000),
    jsonb_build_object('materialId', 'e0000000-0000-0000-0000-0000000000a1', 'qty', 10000, 'totalPaise', 60000)))),
  null, 'the owner records a purchase');
select is((select cost_paise_per_unit from public.raw_materials where name = 'Coffee beans'), 120.0000::numeric,
  'and the beans now cost Rs 1.20 a gram');
reset role;

-- Bills: a regular Latte, a Large with an extra shot.
set local role anon;
select public.upsert_order(pg_temp.latte('01900000-0000-7000-8000-000000000001', 1), 'secret-one');
select public.upsert_order(pg_temp.latte('01900000-0000-7000-8000-000000000002', 2, 'Large',
  '[{"id": "c0000000-0000-0000-0000-0000000000d1", "name": "Extra shot", "pricePaise": 4000}]'::jsonb), 'secret-one');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select is((select qty from public.stock_levels where outlet_id = 'a1000000-0000-0000-0000-0000000000a1' and name = 'Coffee beans'),
  955.000::numeric, 'beans: 1000 - 18 (regular) - 18 (large) - 9 (extra shot)');
select is((select qty from public.stock_levels where outlet_id = 'a1000000-0000-0000-0000-0000000000a1' and name = 'Milk'),
  9500.000::numeric, 'milk: the Large uses its own recipe, 300 ml, not the regular 200 on top');
reset role;

set local role anon;
select public.void_order(jsonb_build_object('orderId', '01900000-0000-7000-8000-000000000002',
  'deviceId', 'd0000000-0000-0000-0000-000000000001', 'reason', 'Customer cancelled',
  'approvedBy', 'a2000000-0000-0000-0000-0000000000a8'), 'secret-one');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select is((select qty from public.stock_levels where outlet_id = 'a1000000-0000-0000-0000-0000000000a1' and name = 'Coffee beans'),
  982.000::numeric, 'a void puts its stock back');

select is(public.record_stock(jsonb_build_object('outletId', 'a1000000-0000-0000-0000-0000000000a1', 'kind', 'wastage',
  'reason', 'Milk split', 'lines', jsonb_build_array(jsonb_build_object('materialId', 'e0000000-0000-0000-0000-0000000000a1', 'qty', 500)))),
  1, 'wastage is recorded');
select throws_ok($$select public.record_stock(jsonb_build_object('outletId', 'a1000000-0000-0000-0000-0000000000a1', 'kind', 'wastage',
  'lines', jsonb_build_array(jsonb_build_object('materialId', 'e0000000-0000-0000-0000-0000000000a1', 'qty', 1))))$$,
  '22023', null, 'wastage needs a reason');
select is(public.record_stock(jsonb_build_object('outletId', 'a1000000-0000-0000-0000-0000000000a1', 'kind', 'count',
  'lines', jsonb_build_array(jsonb_build_object('materialId', 'e0000000-0000-0000-0000-0000000000b1', 'qty', 950)))),
  1, 'a stock count records the difference');
select is((select qty from public.stock_levels where outlet_id = 'a1000000-0000-0000-0000-0000000000a1' and name = 'Coffee beans'),
  950.000::numeric, 'so stock is what was counted');

select isnt(public.transfer_stock(jsonb_build_object('fromOutletId', 'a1000000-0000-0000-0000-0000000000a1',
  'toOutletId', 'a1000000-0000-0000-0000-0000000000a2', 'lines', jsonb_build_array(
    jsonb_build_object('materialId', 'e0000000-0000-0000-0000-0000000000b1', 'qty', 250)))), null, 'beans sent to A Two');
select is((select string_agg(qty::text, '/' order by outlet_name) from public.stock_levels where name = 'Coffee beans'),
  '700.000/250.000', 'out of one outlet, into the other');
select is((select (p ->> 'cogsPaise')::int from public.profit_and_loss('a1000000-0000-0000-0000-000000000000', '2026-11-01', '2026-11-30') p),
  3360, 'cost of items sold: the Latte that stayed sold, 18 g beans + 200 ml milk');
reset role;

-- Manager A2 runs A Two only; cashiers see no inventory; other businesses nothing.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a9"}', true);
select throws_ok($$select public.record_stock(jsonb_build_object('outletId', 'a1000000-0000-0000-0000-0000000000a1', 'kind', 'count',
  'lines', jsonb_build_array(jsonb_build_object('materialId', 'e0000000-0000-0000-0000-0000000000b1', 'qty', 0))))$$,
  '42501', null, 'a manager cannot change stock at an outlet they do not run');
select throws_ok($$insert into public.raw_materials (org_id, name, unit) values ('a1000000-0000-0000-0000-000000000000', 'Sugar', 'g')$$,
  '42501', null, 'only owners add materials');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select is((select count(*) from public.stock_movements), 0::bigint, 'cashiers see no stock');
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select is((select count(*) from public.stock_levels), 0::bigint, 'another business sees nothing');
reset role;

select * from finish();
rollback;
