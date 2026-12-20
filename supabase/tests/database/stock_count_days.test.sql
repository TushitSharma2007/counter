-- The inventory overview's count tracker: the days stock was counted at an outlet, for people who
-- run that outlet only.
begin;
select plan(4);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a2', 'manager-a@test.local');
insert into public.profiles (id, full_name) values
  ('a0000000-0000-0000-0000-00000000000a', 'Owner A'),
  ('a0000000-0000-0000-0000-0000000000a2', 'Manager A');
insert into public.orgs (id, name, slug) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a');
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE'),
  ('a1000000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000000', 'A Two', 'ATWO');
insert into public.memberships (org_id, user_id, role, outlet_ids) values
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a2', 'manager',
   '{a1000000-0000-0000-0000-0000000000a2}');
insert into public.raw_materials (id, org_id, name, unit) values
  ('e0000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'Milk', 'ml');

insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise, business_date) values
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'e0000000-0000-0000-0000-0000000000a1', 'count', 10, 0, '2026-12-03'),
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'e0000000-0000-0000-0000-0000000000a1', 'count', -5, 0, '2026-12-03'),
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'e0000000-0000-0000-0000-0000000000a1', 'count', 2, 0, '2026-12-07'),
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'e0000000-0000-0000-0000-0000000000a1', 'wastage', -1, 0, '2026-12-05'),
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'e0000000-0000-0000-0000-0000000000a1', 'count', 1, 0, '2026-11-30');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select is(public.stock_count_days('a1000000-0000-0000-0000-0000000000a1', '2026-12-01', '2026-12-31'),
  '{2026-12-03,2026-12-07}'::date[], 'each counted day once, only counts, only in the range');
select is(public.stock_count_days('a1000000-0000-0000-0000-0000000000a2', '2026-12-01', '2026-12-31'),
  '{}'::date[], 'an outlet with no counts has no days');
select throws_ok($$ select public.stock_count_days('a1000000-0000-0000-0000-0000000000a1', '2026-01-01', '2026-12-31') $$,
  '22023', null, 'a long range is refused');

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a2"}', true);
select throws_ok($$ select public.stock_count_days('a1000000-0000-0000-0000-0000000000a1', '2026-12-01', '2026-12-31') $$,
  '42501', null, 'a manager of another outlet can''t see it');

select * from finish();
rollback;
