-- Bulk menu changes: the owner switches items off, moves them, sets GST and changes prices
-- (sizes too, to whole rupees, logged); a manager can't; another business's items never change.
begin;
select plan(8);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a2', 'manager-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a1', 'cashier-a@test.local'),
  ('b0000000-0000-0000-0000-00000000000b', 'owner-b@test.local');
insert into public.profiles (id, full_name) values
  ('a0000000-0000-0000-0000-00000000000a', 'Owner A'),
  ('a0000000-0000-0000-0000-0000000000a2', 'Manager A'),
  ('a0000000-0000-0000-0000-0000000000a1', 'Cashier A'),
  ('b0000000-0000-0000-0000-00000000000b', 'Owner B');
insert into public.orgs (id, name, slug) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a'),
  ('b1000000-0000-0000-0000-000000000000', 'Org B', 'org-b');
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE'),
  ('a1000000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000000', 'A Two', 'ATWO');
insert into public.memberships (org_id, user_id, role, outlet_ids) values
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a2', 'manager',
   '{a1000000-0000-0000-0000-0000000000a2}'),
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a1', 'cashier',
   '{a1000000-0000-0000-0000-0000000000a1}'),
  ('b1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-00000000000b', 'owner', '{}');

insert into public.categories (id, org_id, name) values
  ('ac000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'Cold Coffee'),
  ('bc000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000000', 'B Things');
insert into public.modifier_groups (id, org_id, name) values
  ('a9000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'Milk'),
  ('b9000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000000', 'B Milk');

insert into public.categories (id, org_id, name) values
  ('ac000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000000', 'Hot Coffee');
insert into public.items (id, org_id, category_id, name, code, price_paise) values
  ('a1100000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'ac000000-0000-0000-0000-000000000001', 'Cold Coffee', 'CC', 14900),
  ('a1100000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000000', 'ac000000-0000-0000-0000-000000000001', 'Latte', 'LT', 9900),
  ('b1100000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000000', 'bc000000-0000-0000-0000-000000000001', 'B Item', 'BI', 10000);
insert into public.item_variants (org_id, item_id, name, price_paise) values
  ('a1000000-0000-0000-0000-000000000000', 'a1100000-0000-0000-0000-000000000002', 'Large', 12900);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a2"}', true);
select throws_ok(
  $$select public.bulk_update_items('a1000000-0000-0000-0000-000000000000',
    array['a1100000-0000-0000-0000-000000000001']::uuid[], '{"isActive": false}')$$,
  '42501', null, 'a manager can''t change the menu');

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select is(public.bulk_update_items('a1000000-0000-0000-0000-000000000000',
  array['a1100000-0000-0000-0000-000000000001', 'a1100000-0000-0000-0000-000000000002',
        'b1100000-0000-0000-0000-000000000001']::uuid[],
  '{"isActive": false, "categoryId": "ac000000-0000-0000-0000-000000000002", "taxRateBp": 1800}'), 2,
  'two of the owner''s items change; the other business''s id is ignored');
select is(public.bulk_update_items('a1000000-0000-0000-0000-000000000000',
  array['a1100000-0000-0000-0000-000000000001', 'a1100000-0000-0000-0000-000000000002']::uuid[],
  '{"pricePct": 10}'), 2, 'prices up 10%');
select throws_ok(
  $$select public.bulk_update_items('a1000000-0000-0000-0000-000000000000', '{}'::uuid[], '{"isActive": true}')$$,
  '22023', null, 'nothing picked');
reset role;

select is((select string_agg(is_active::text || '/' || category_id::text || '/' || tax_rate_bp, ',' order by code)
           from public.items where org_id = 'a1000000-0000-0000-0000-000000000000'),
  'false/ac000000-0000-0000-0000-000000000002/1800,false/ac000000-0000-0000-0000-000000000002/1800',
  'switched off, moved, 18% GST');
select is((select string_agg(price_paise::text, ',' order by code) from public.items
           where org_id = 'a1000000-0000-0000-0000-000000000000'), '16400,10900',
  '₹149 + 10% = ₹164 and ₹99 + 10% = ₹109, to whole rupees');
select is((select price_paise from public.item_variants where item_id = 'a1100000-0000-0000-0000-000000000002'), 14200::bigint,
  'sizes change too: ₹129 + 10% = ₹142');
select is((select count(*)::int from public.audit_log where action = 'menu.bulk_price' and org_id = 'a1000000-0000-0000-0000-000000000000'), 1,
  'the price change is in the audit log');

select * from finish();
rollback;
