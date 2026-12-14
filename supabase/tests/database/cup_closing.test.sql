-- Cup closing: staff count cups at opening and closing on the counter (stock becomes the count,
-- the first count keeps what was expected), sales take cups through the recipe, wasted cups are
-- marked once even when sent twice, a drink taken off after it was made wastes its cup, and the
-- day's row has every number the old cup closing sheet had. Other outlets and businesses can't.
begin;
select plan(19);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('b0000000-0000-0000-0000-00000000000b', 'owner-b@test.local');
insert into public.profiles (id, full_name) values
  ('a0000000-0000-0000-0000-00000000000a', 'Owner A'),
  ('b0000000-0000-0000-0000-00000000000b', 'Owner B');
insert into public.orgs (id, name, slug) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a'),
  ('b1000000-0000-0000-0000-000000000000', 'Org B', 'org-b');
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE'),
  ('a1000000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000000', 'A Two', 'ATWO');
insert into public.memberships (id, org_id, user_id, role, outlet_ids) values
  ('a2000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('b2000000-0000-0000-0000-00000000000b', 'b1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-00000000000b', 'owner', '{}');
insert into public.devices (id, org_id, outlet_id, code, label, kind, secret_hash) values
  ('d0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T1', 'Counter', 'counter', encode(extensions.digest('secret-one', 'sha256'), 'hex')),
  ('d0000000-0000-0000-0000-000000000009', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a2',
   'T1', 'A Two counter', 'counter', encode(extensions.digest('secret-nine', 'sha256'), 'hex'));

-- Menu: Cold Coffee takes a 350 ml cup and milk.
insert into public.categories (id, org_id, name) values
  ('c0000000-0000-0000-0000-0000000000c1', 'a1000000-0000-0000-0000-000000000000', 'Cold Coffee');
insert into public.items (id, org_id, category_id, name, code, price_paise, tax_rate_bp, food) values
  ('c0000000-0000-0000-0000-0000000000f1', 'a1000000-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-0000000000c1',
   'Cold Coffee', 'CC', 14900, 500, 'veg');
insert into public.raw_materials (id, org_id, name, unit, is_cup) values
  ('e0000000-0000-0000-0000-000000000350', 'a1000000-0000-0000-0000-000000000000', 'Cup 350 ml', 'pc', true),
  ('e0000000-0000-0000-0000-000000000240', 'a1000000-0000-0000-0000-000000000000', 'Cup 240 ml', 'pc', true),
  ('e0000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'Milk', 'ml', false);
insert into public.recipe_lines (org_id, item_id, raw_material_id, qty) values
  ('a1000000-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-0000000000f1', 'e0000000-0000-0000-0000-000000000350', 1),
  ('a1000000-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-0000000000f1', 'e0000000-0000-0000-0000-0000000000a1', 200);

select throws_ok($$insert into public.raw_materials (org_id, name, unit, is_cup)
  values ('a1000000-0000-0000-0000-000000000000', 'Cup by weight', 'g', true)$$,
  '23514', null, 'a cup is counted in pieces');

-- 50 cups were left last night; the store sent 20 this morning.
create temp table t (k text, v jsonb);
grant all on t to anon, authenticated;
insert into t values ('day', to_jsonb(private.business_day_now('a1000000-0000-0000-0000-000000000000')));
insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, business_date) values
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'e0000000-0000-0000-0000-000000000350',
   'opening', 50, (select (v #>> '{}')::date - 1 from t where k = 'day')),
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'e0000000-0000-0000-0000-000000000350',
   'transfer_in', 20, (select (v #>> '{}')::date from t where k = 'day'));

create function pg_temp.cups() returns numeric language sql as $$
  select sum(qty) from public.stock_movements
  where outlet_id = 'a1000000-0000-0000-0000-0000000000a1' and raw_material_id = 'e0000000-0000-0000-0000-000000000350';
$$;
create function pg_temp.count(p_kind text, p_n int) returns jsonb language sql as $$
  select jsonb_build_object('outletId', 'a1000000-0000-0000-0000-0000000000a1', 'kind', p_kind,
    'counts', jsonb_build_array(jsonb_build_object('materialId', 'e0000000-0000-0000-0000-000000000350', 'counted', p_n)),
    'by', jsonb_build_object('membershipId', null, 'name', 'Ravi'));
$$;
grant execute on function pg_temp.cups, pg_temp.count to anon, authenticated;

-- Opening count on the counter tablet ----------------------------------------------------------
set local role anon;
select throws_ok($$select public.count_cups(pg_temp.count('opening', 68), 'd0000000-0000-0000-0000-000000000001', 'wrong')$$,
  '28000', null, 'a wrong device key cannot count');
select throws_ok($$select public.count_cups(pg_temp.count('opening', 68), 'd0000000-0000-0000-0000-000000000009', 'secret-nine')$$,
  '42501', null, 'another outlet''s counter cannot count here');
select is(public.count_cups(pg_temp.count('opening', 68), 'd0000000-0000-0000-0000-000000000001', 'secret-one'), 1,
  'the counter counts 68 cups at opening');
reset role;
select is((select expected::int || '/' || counted from public.cup_counts where kind = 'opening' and outlet_id = 'a1000000-0000-0000-0000-0000000000a1'), '70/68',
  'Counter expected 70 (50 + 20 from the store)');
set local role anon;
select public.count_cups(pg_temp.count('opening', 69), 'd0000000-0000-0000-0000-000000000001', 'secret-one');
reset role;
select is((select expected::int || '/' || counted from public.cup_counts where kind = 'opening' and outlet_id = 'a1000000-0000-0000-0000-0000000000a1') || ' ' || pg_temp.cups()::int,
  '70/69 69', 'a recount keeps what was expected, and stock is what was counted');

-- Two Cold Coffees sold -------------------------------------------------------------------------
create function pg_temp.bill(p_id text, p_seq int, p_qty int) returns jsonb language sql as $$
  select jsonb_build_object(
    'id', p_id, 'deviceId', 'd0000000-0000-0000-0000-000000000001', 'outletId', 'a1000000-0000-0000-0000-0000000000a1',
    'financialYear', '2627', 'billSeq', p_seq, 'billNumber', 'AONE-T1/2627/' || lpad(p_seq::text, 6, '0'),
    'businessDate', (select v #>> '{}' from t where k = 'day'), 'createdAt', now(), 'orderType', 'takeaway',
    'customerPhone', null,
    'billedBy', jsonb_build_object('membershipId', null, 'name', 'Ravi'),
    'tax', jsonb_build_object('gstScheme', 'regular', 'pricesIncludeTax', true, 'rounding', 'bill'),
    'totals', jsonb_build_object('itemTotalPaise', 14900 * p_qty, 'taxablePaise', 14190 * p_qty, 'cgstPaise', 355 * p_qty,
                                 'sgstPaise', 355 * p_qty, 'roundOffPaise', 0, 'totalPaise', 14900 * p_qty),
    'lines', jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid(), 'itemId', 'c0000000-0000-0000-0000-0000000000f1', 'name', 'Cold Coffee', 'variantName', null,
      'modifiers', '[]'::jsonb, 'unitPaise', 14900, 'qty', p_qty, 'taxRateBp', 500, 'lineTotalPaise', 14900 * p_qty)),
    'payments', jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid(), 'mode', 'cash', 'amountPaise', 14900 * p_qty, 'tenderedPaise', null)));
$$;
grant execute on function pg_temp.bill to anon, authenticated;
set local role anon;
select public.upsert_order(pg_temp.bill('01900000-0000-7000-8000-000000000001', 1, 2), 'secret-one');
reset role;
select is(pg_temp.cups()::int, 67, 'each Cold Coffee takes its cup');

-- A cup marked wasted, sent twice ---------------------------------------------------------------
set local role anon;
select public.waste_cups('{"outletId": "a1000000-0000-0000-0000-0000000000a1", "materialId": "e0000000-0000-0000-0000-000000000350",
  "qty": 1, "reason": "Cracked", "clientId": "01900000-0000-7000-8000-0000000000e1"}', 'd0000000-0000-0000-0000-000000000001', 'secret-one');
select public.waste_cups('{"outletId": "a1000000-0000-0000-0000-0000000000a1", "materialId": "e0000000-0000-0000-0000-000000000350",
  "qty": 1, "reason": "Cracked", "clientId": "01900000-0000-7000-8000-0000000000e1"}', 'd0000000-0000-0000-0000-000000000001', 'secret-one');
select throws_ok($$select public.waste_cups('{"outletId": "a1000000-0000-0000-0000-0000000000a1", "materialId": "e0000000-0000-0000-0000-000000000350",
  "qty": 1, "reason": " "}', 'd0000000-0000-0000-0000-000000000001', 'secret-one')$$, '22023', null, 'a wasted cup needs a reason');
select throws_ok($$select public.waste_cups('{"outletId": "a1000000-0000-0000-0000-0000000000a1", "materialId": "e0000000-0000-0000-0000-0000000000a1",
  "qty": 1, "reason": "Spilt"}', 'd0000000-0000-0000-0000-000000000001', 'secret-one')$$, '22023', null, 'only cups are wasted here');
reset role;
select is(pg_temp.cups()::int, 66, 'sending the same wasted cup twice counts it once');

-- A Cold Coffee taken off its KOT after the kitchen made it --------------------------------------
create function pg_temp.s(p_version int, p_qty int, p_changes jsonb) returns jsonb language sql as $$
  select jsonb_build_object(
    'deviceId', 'd0000000-0000-0000-0000-000000000001',
    'order', jsonb_build_object(
      'id', '01930000-0000-7000-8000-000000000001', 'outletId', 'a1000000-0000-0000-0000-0000000000a1',
      'deviceId', 'd0000000-0000-0000-0000-000000000001', 'orderType', 'takeaway', 'table', null,
      'customerPhone', null, 'openedAt', now(),
      'openedBy', jsonb_build_object('membershipId', null, 'name', 'Ravi'), 'status', 'open', 'rev', p_version),
    'kots', jsonb_build_array(jsonb_build_object(
      'id', '01930000-0000-7000-8000-0000000000c1', 'orderId', '01930000-0000-7000-8000-000000000001',
      'deviceId', 'd0000000-0000-0000-0000-000000000001', 'deviceCode', 'T1',
      'outletId', 'a1000000-0000-0000-0000-0000000000a1', 'businessDate', (select v #>> '{}' from t where k = 'day'),
      'seq', 7, 'createdAt', now(), 'createdBy', jsonb_build_object('membershipId', null, 'name', 'Ravi'),
      'items', jsonb_build_array(jsonb_build_object('key', 'cc||', 'itemId', 'c0000000-0000-0000-0000-0000000000f1',
        'name', 'Cold Coffee', 'modifiers', '[]'::jsonb, 'unitPaise', 14900, 'taxRateBp', 500, 'qty', p_qty)),
      'version', p_version, 'cancelled', false, 'changes', p_changes, 'kitchenStatus', 'new')));
$$;
grant execute on function pg_temp.s to anon, authenticated;
set local role anon;
select public.save_running_order(pg_temp.s(1, 2, '[]'), 'secret-one');
reset role;
update public.kots set kitchen_status = 'ready' where id = '01930000-0000-7000-8000-0000000000c1';
set local role anon;
select public.save_running_order(pg_temp.s(2, 1,
  '[{"at":"2026-12-14T06:10:00Z","by":{"membershipId":null,"name":"Ravi"},"reason":"Customer left","removed":[{"key":"cc||","name":"Cold Coffee","qty":1}]}]'),
  'secret-one');
-- Sent again (a retry): the same change is not wasted twice.
select public.save_running_order(pg_temp.s(2, 1,
  '[{"at":"2026-12-14T06:10:00Z","by":{"membershipId":null,"name":"Ravi"},"reason":"Customer left","removed":[{"key":"cc||","name":"Cold Coffee","qty":1}]}]'),
  'secret-one');
reset role;
select is((select qty::int || ' ' || reason from public.stock_movements where kind = 'wastage' and reason like 'Taken off%'),
  '-1 Taken off KOT 7 after it was made', 'the cup of a drink taken off after it was made is wasted, once');
select is((select count(*) from public.stock_movements where raw_material_id = 'e0000000-0000-0000-0000-0000000000a1' and kind = 'wastage'),
  0::bigint, 'only the cup counts as wasted, not the milk');

-- Closing count and the day's row ---------------------------------------------------------------
set local role anon;
select public.count_cups(pg_temp.count('closing', 60), 'd0000000-0000-0000-0000-000000000001', 'secret-one');
select is((public.outlet_cups('a1000000-0000-0000-0000-0000000000a1', 'd0000000-0000-0000-0000-000000000001', 'secret-one')
  -> 'cups' -> 1 -> 'closing' ->> 'counted')::int, 60, 'the counter sees its closing count');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
insert into t select 'row', r from jsonb_array_elements(public.cup_report('a1000000-0000-0000-0000-0000000000a1',
  (select (v #>> '{}')::date from t where k = 'day'), (select (v #>> '{}')::date from t where k = 'day'))) r
  where r ->> 'cup' = 'Cup 350 ml';
select is((select v - 'day' - 'cup' from t where k = 'row'),
  '{"lastNight": 50, "fromStore": 20, "openingExpected": 70, "openingCounted": 69, "sold": 2, "wasted": 2,
    "closingExpected": 65, "closingCounted": 60}'::jsonb,
  'the day''s row: last night, from the store, opening, sold, wasted, closing');
select is(jsonb_array_length(public.cup_report('a1000000-0000-0000-0000-0000000000a1',
  (select (v #>> '{}')::date from t where k = 'day'), (select (v #>> '{}')::date from t where k = 'day'))), 1,
  'a cup with nothing that day has no row');
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select throws_ok($$select public.cup_report('a1000000-0000-0000-0000-0000000000a1', current_date, current_date)$$,
  '42501', null, 'another business cannot read the cups');
select is((select count(*) from public.cup_counts), 0::bigint, 'nor the counts');
reset role;

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is(jsonb_array_length(public.outlet_sheet_export('a1000000-0000-0000-0000-0000000000a1') -> 'cups'), 2,
  'the outlet''s sheet gets the cups of every day this month and last');
select is(jsonb_typeof(public.outlet_sheet_export('a1000000-0000-0000-0000-0000000000a1') -> 'cupsEarlier'), 'array',
  'and the cup days before them, to carry the sealed cups forward');
reset role;

select * from finish();
rollback;
