-- The day stays open until staff close it: cup counts and wasted cups go on the outlet's open
-- drawer's day, not the clock's. A drawer forgotten for days does not hold the day back.
begin;
select plan(5);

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

create temp table t (k text, v date);
grant all on t to anon, authenticated;
insert into t values ('today', private.business_day_now('a1000000-0000-0000-0000-000000000000'));
create function pg_temp.count(p_n int) returns jsonb language sql as $$
  select jsonb_build_object('outletId', 'a1000000-0000-0000-0000-0000000000a1', 'kind', 'closing',
    'counts', jsonb_build_array(jsonb_build_object('materialId', 'e0000000-0000-0000-0000-000000000350', 'counted', p_n)),
    'by', jsonb_build_object('membershipId', null, 'name', 'Ravi'));
$$;
grant execute on function pg_temp.count to anon, authenticated;

select is(private.outlet_day('a1000000-0000-0000-0000-0000000000a1'), (select v from t where k = 'today'),
  'no drawer open: the clock''s business day');

-- Yesterday's drawer is still open (past midnight, past the day-close hour).
insert into public.shifts (id, org_id, outlet_id, device_id, business_date, opened_at, opened_by_name, opening_cash_paise)
values ('5f000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
        'd0000000-0000-0000-0000-000000000001', (select v - 1 from t where k = 'today'), now() - interval '20 hours', 'Ravi', 0);

select is(private.outlet_day('a1000000-0000-0000-0000-0000000000a1'), (select v - 1 from t where k = 'today'),
  'an open drawer keeps its day');
select is(private.outlet_day('a1000000-0000-0000-0000-0000000000a2'), (select v from t where k = 'today'),
  'another outlet is on its own day');

set local role anon;
select public.count_cups(pg_temp.count(40), 'd0000000-0000-0000-0000-000000000001', 'secret-one');
reset role;
select is((select business_date from public.cup_counts where outlet_id = 'a1000000-0000-0000-0000-0000000000a1'),
  (select v - 1 from t where k = 'today'), 'the closing count goes on the open day');

update public.shifts set business_date = (select v - 5 from t where k = 'today');
select is(private.outlet_day('a1000000-0000-0000-0000-0000000000a1'), (select v from t where k = 'today'),
  'a drawer forgotten for days does not hold the day back');

select * from finish();
rollback;
