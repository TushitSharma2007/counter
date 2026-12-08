-- Inventory v2: profit by item (cost from the stock each sale used, revenue without GST),
-- production of in-house batches, the stock report, and SOPs.
begin;
select plan(35);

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
  select jsonb_set(jsonb_set(jsonb_set(jsonb_set(pg_temp.bill(p_id, 'd0000000-0000-0000-0000-000000000001', 'T1', p_seq),
    '{lines,0,name}', '"Latte"'),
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

-- Bills: a regular Latte, a Large with an extra shot, and a line with no item (no recipe).
set local role anon;
select public.upsert_order(pg_temp.latte('01900000-0000-7000-8000-000000000001', 1), 'secret-one');
select public.upsert_order(pg_temp.latte('01900000-0000-7000-8000-000000000002', 2, 'Large',
  '[{"id": "c0000000-0000-0000-0000-0000000000d1", "name": "Extra shot", "pricePaise": 4000}]'::jsonb), 'secret-one');
select public.upsert_order(pg_temp.bill('01900000-0000-7000-8000-000000000003', 'd0000000-0000-0000-0000-000000000001', 'T1', 3), 'secret-one');
reset role;

-- Profit by item -------------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select is((select count(*) from public.stock_movements where kind = 'sale' and order_item_id is null
           and order_id::text like '01900000%'), 0::bigint, 'every sale movement names its bill line');
select is((select jsonb_agg(jsonb_build_object('n', x ->> 'name', 'v', x ->> 'variantName', 'q', x -> 'qty',
                  'r', x -> 'revenuePaise', 'c', x -> 'costPaise', 'u', x -> 'uncostedQty') order by x ->> 'variantName' nulls first, x ->> 'name')
           from jsonb_array_elements(public.item_profit('a1000000-0000-0000-0000-000000000000', '2026-11-10', '2026-11-10')) x),
  '[{"n": "Cold Coffee", "v": null, "q": 1, "r": 14190, "c": 0, "u": 1},
    {"n": "Latte", "v": null, "q": 1, "r": 14190, "c": 3360, "u": 0},
    {"n": "Latte", "v": "Large", "q": 1, "r": 14190, "c": 5040, "u": 0}]'::jsonb,
  'revenue without GST; cost from the recipe each sold (Large: its own milk and an extra shot)');
reset role;

set local role anon;
select public.void_order(jsonb_build_object('orderId', '01900000-0000-7000-8000-000000000002',
  'deviceId', 'd0000000-0000-0000-0000-000000000001', 'reason', 'Customer cancelled',
  'approvedBy', 'a2000000-0000-0000-0000-0000000000a8'), 'secret-one');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select is((select count(*) from jsonb_array_elements(public.item_profit('a1000000-0000-0000-0000-000000000000', '2026-11-10', '2026-11-10'))),
  2::bigint, 'a voided bill drops out');
select is((select count(*) from public.stock_movements where kind = 'void' and order_item_id is not null), 1::bigint * (
           select count(*) from public.stock_movements where kind = 'void'), 'the void''s stock movements name the line too');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a9"}', true);
select is(public.item_profit('a1000000-0000-0000-0000-000000000000', '2026-11-10', '2026-11-10'), '[]'::jsonb,
  'a manager sees only their own outlets');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select throws_ok($$select public.item_profit('a1000000-0000-0000-0000-000000000000', '2026-11-10', '2026-11-10')$$,
  '42501', null, 'a cashier doesn''t see profit');
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select throws_ok($$select public.item_profit('a1000000-0000-0000-0000-000000000000', '2026-11-10', '2026-11-10')$$,
  '42501', null, 'nor does another café');
reset role;

-- Production: batches made in-house -----------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
-- Cold brew: one batch of 2 L takes 200 g of beans. Vanilla syrup is made here too.
insert into public.raw_materials (id, org_id, name, unit, batch_yield) values
  ('e0000000-0000-0000-0000-0000000000c1', 'a1000000-0000-0000-0000-000000000000', 'Cold brew', 'ml', 2000),
  ('e0000000-0000-0000-0000-0000000000c2', 'a1000000-0000-0000-0000-000000000000', 'Vanilla syrup', 'ml', 1000);
select is(public.save_batch_recipe(jsonb_build_object('materialId', 'e0000000-0000-0000-0000-0000000000c1',
  'lines', jsonb_build_array(jsonb_build_object('materialId', 'e0000000-0000-0000-0000-0000000000b1', 'qty', 200)))),
  12.0000::numeric, 'the batch recipe sets its cost: Rs 240 of beans for 2 L is 12 paise a ml');
select throws_ok($$select public.save_batch_recipe(jsonb_build_object('materialId', 'e0000000-0000-0000-0000-0000000000c2',
  'lines', jsonb_build_array(jsonb_build_object('materialId', 'e0000000-0000-0000-0000-0000000000c1', 'qty', 100))))$$,
  '22023', null, 'a batch can''t use something else made here');
select throws_ok($$update public.raw_materials set batch_yield = 1000 where id = 'e0000000-0000-0000-0000-0000000000b1'$$,
  '22023', null, 'a batch input can''t be switched to made here');
select throws_ok($$select public.record_production(jsonb_build_object('outletId', 'a1000000-0000-0000-0000-0000000000a1',
  'materialId', 'e0000000-0000-0000-0000-0000000000c2', 'qty', 500))$$,
  '22023', null, 'nothing is made without a batch recipe');
select throws_ok($$select public.record_production(jsonb_build_object('outletId', 'a1000000-0000-0000-0000-0000000000a1',
  'materialId', 'e0000000-0000-0000-0000-0000000000b1', 'qty', 500))$$,
  '22023', null, 'a bought material isn''t made');

-- The manager at A One makes half a batch (1 L).
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a8"}', true);
select isnt(public.record_production(jsonb_build_object('outletId', 'a1000000-0000-0000-0000-0000000000a1',
  'materialId', 'e0000000-0000-0000-0000-0000000000c1', 'qty', 1000, 'note', 'Morning batch')), null,
  'a manager records a batch at their outlet');
select is((select jsonb_agg(jsonb_build_object('k', kind, 'q', qty, 'c', unit_cost_paise) order by kind)
           from public.stock_movements where production_id is not null),
  '[{"k": "production_in", "q": 1000.000, "c": 12.0000}, {"k": "production_out", "q": -100.000, "c": 120.0000}]'::jsonb,
  'half a batch uses 100 g of beans and puts 1 L in at their cost');
select is((select count(distinct production_id) from public.stock_movements where production_id is not null), 1::bigint,
  'both sides share one batch id');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a9"}', true);
select throws_ok($$select public.record_production(jsonb_build_object('outletId', 'a1000000-0000-0000-0000-0000000000a1',
  'materialId', 'e0000000-0000-0000-0000-0000000000c1', 'qty', 1000))$$,
  '42501', null, 'a manager can''t make batches at another outlet');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select throws_ok($$select public.record_production(jsonb_build_object('outletId', 'a1000000-0000-0000-0000-0000000000a1',
  'materialId', 'e0000000-0000-0000-0000-0000000000c1', 'qty', 1000))$$,
  '42501', null, 'nor can a cashier');
select throws_ok($$select public.save_batch_recipe(jsonb_build_object('materialId', 'e0000000-0000-0000-0000-0000000000c1',
  'lines', '[]'::jsonb))$$, '42501', null, 'only the owner changes a batch recipe');
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select throws_ok($$select public.save_batch_recipe(jsonb_build_object('materialId', 'e0000000-0000-0000-0000-0000000000c1',
  'lines', '[]'::jsonb))$$, '42501', null, 'another café can''t touch it');

-- Opening-closing stock report ----------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
-- A count today finds 100 ml less milk than the books say.
select public.record_stock(jsonb_build_object('outletId', 'a1000000-0000-0000-0000-0000000000a1', 'kind', 'count',
  'lines', jsonb_build_array(jsonb_build_object('materialId', 'e0000000-0000-0000-0000-0000000000a1', 'qty', 9700))));
select is((select jsonb_agg(jsonb_build_object('n', x ->> 'name', 'o', (x ->> 'opening')::numeric, 'p', (x ->> 'purchased')::numeric,
                  's', (x ->> 'sold')::numeric, 'c', (x ->> 'closing')::numeric, 'sc', x -> 'soldCostPaise', 'v', x -> 'closingValuePaise'))
           from jsonb_array_elements(public.stock_report('a1000000-0000-0000-0000-0000000000a1', '2026-11-10', '2026-11-10')) x),
  '[{"n": "Coffee beans", "o": 0, "p": 1000, "s": 18, "c": 982, "sc": 2160, "v": 117840},
    {"n": "Cold brew", "o": 0, "p": 0, "s": 0, "c": 0, "sc": 0, "v": 0},
    {"n": "Milk", "o": 0, "p": 10000, "s": 200, "c": 9800, "sc": 1200, "v": 58800},
    {"n": "Vanilla syrup", "o": 0, "p": 0, "s": 0, "c": 0, "sc": 0, "v": 0}]'::jsonb,
  'the day of the purchase: bought, sold (the void put the Large back), closing at cost');
select is((select jsonb_agg(jsonb_build_object('n', x ->> 'name', 'o', (x ->> 'opening')::numeric, 'm', (x ->> 'made')::numeric,
                  'b', (x ->> 'usedInBatches')::numeric, 'd', (x ->> 'countDifference')::numeric, 'dc', x -> 'countCostPaise',
                  'c', (x ->> 'closing')::numeric))
           from jsonb_array_elements(public.stock_report('a1000000-0000-0000-0000-0000000000a1', '2026-11-11',
                                                         (now() at time zone 'Asia/Kolkata')::date)) x
           where x ->> 'name' in ('Coffee beans', 'Cold brew', 'Milk')),
  '[{"n": "Coffee beans", "o": 982, "m": 0, "b": 100, "d": 0, "dc": 0, "c": 882},
    {"n": "Cold brew", "o": 0, "m": 1000, "b": 0, "d": 0, "dc": 0, "c": 1000},
    {"n": "Milk", "o": 9800, "m": 0, "b": 0, "d": -100, "dc": -600, "c": 9700}]'::jsonb,
  'since then: opening carried over, the batch made and its beans, the count difference at cost');
select is(jsonb_array_length(public.stock_report('a1000000-0000-0000-0000-0000000000a2', '2026-11-10', '2026-11-10')), 4,
  'another outlet lists the same materials, with its own (empty) stock');
select throws_ok($$select public.stock_report('a1000000-0000-0000-0000-0000000000a1', '2026-01-01', '2027-12-31')$$,
  '22023', null, 'at most 400 days');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a9"}', true);
select throws_ok($$select public.stock_report('a1000000-0000-0000-0000-0000000000a1', '2026-11-10', '2026-11-10')$$,
  '42501', null, 'a manager sees only their own outlets');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select throws_ok($$select public.stock_report('a1000000-0000-0000-0000-0000000000a1', '2026-11-10', '2026-11-10')$$,
  '42501', null, 'a cashier doesn''t see the stock report');
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select throws_ok($$select public.stock_report('a1000000-0000-0000-0000-0000000000a1', '2026-11-10', '2026-11-10')$$,
  '42501', null, 'nor does another café');

-- Switching cold brew back to bought drops its batch recipe.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
update public.raw_materials set batch_yield = null where id = 'e0000000-0000-0000-0000-0000000000c1';
select is((select count(*) from public.recipe_lines where prepared_id is not null), 0::bigint,
  'a material bought again has no batch recipe');
reset role;

-- SOPs ------------------------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
insert into public.sops (org_id, item_id, steps) values
  ('a1000000-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-0000000000f1', E'1. Pull a double shot.
2. Steam 200 ml milk.');
insert into public.sops (org_id, material_id, steps) values
  ('a1000000-0000-0000-0000-000000000000', 'e0000000-0000-0000-0000-0000000000c1', 'Steep 200 g coarse beans in 2 L cold water for 16 hours.');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select is((select count(*) from public.sops), 2::bigint, 'staff read the café''s SOPs');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a8"}', true);
select throws_ok($$insert into public.sops (org_id, item_id, steps) values
  ('a1000000-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-0000000000f1', 'Mine')$$,
  '42501', null, 'only the owner writes them');
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select is((select count(*) from public.sops), 0::bigint, 'another café sees none');
reset role;

set local role anon;
select is((select jsonb_agg(x ->> 'name') from jsonb_array_elements(public.outlet_sops(
           'a1000000-0000-0000-0000-0000000000a1', 'd0000000-0000-0000-0000-000000000001', 'secret-one')) x),
  '["Latte", "Cold brew"]'::jsonb, 'the counter tablet reads them with its key: items first, then batches');
select throws_ok($$select public.outlet_sops('a1000000-0000-0000-0000-0000000000a2',
  'd0000000-0000-0000-0000-000000000001', 'secret-one')$$, '42501', null, 'but only for its own outlet');
select throws_ok($$select public.outlet_sops('a1000000-0000-0000-0000-0000000000a1')$$,
  '42501', null, 'and not without a key');
reset role;

select * from finish();
rollback;
