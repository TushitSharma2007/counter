-- Daily sales target: only owners set it; the day is measured against its own target instead of a
-- seventh of the week's, with or without a week target; the dashboard and daily summary carry it.
-- Other businesses can't see it.
begin;
select plan(9);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000cc', 'cashier-a@test.local'),
  ('b0000000-0000-0000-0000-00000000000b', 'owner-b@test.local');
insert into public.profiles (id, full_name) values
  ('a0000000-0000-0000-0000-00000000000a', 'Owner A'),
  ('a0000000-0000-0000-0000-0000000000cc', 'Cashier A'),
  ('b0000000-0000-0000-0000-00000000000b', 'Owner B');
insert into public.orgs (id, name, slug) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a'),
  ('b1000000-0000-0000-0000-000000000000', 'Org B', 'org-b');
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE'),
  ('a1000000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000000', 'A Two', 'ATWO');
insert into public.memberships (id, org_id, user_id, role, outlet_ids) values
  ('a2000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('a2000000-0000-0000-0000-0000000000cc', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000cc', 'cashier',
   '{a1000000-0000-0000-0000-0000000000a1}'),
  ('b2000000-0000-0000-0000-00000000000b', 'b1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-00000000000b', 'owner', '{}');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
-- A One: ₹70,000 for the week of 6 Dec, and ₹15,000 for Saturday 12 Dec. A Two: only a day target.
insert into public.sales_targets (org_id, outlet_id, week_start, target_paise)
  values ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '2026-12-06', 7000000);
select lives_ok($$insert into public.day_targets (org_id, outlet_id, day, target_paise) values
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '2026-12-12', 1500000),
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a2', '2026-12-12', 800000)$$,
  'the owner sets a target for one day');

create temp table t (k text, v jsonb);
grant all on t to authenticated;
reset role;
insert into t values
  ('one', private.target_days('a1000000-0000-0000-0000-0000000000a1', '2026-12-11', '2026-12-12')),
  ('two', private.target_days('a1000000-0000-0000-0000-0000000000a2', '2026-12-11', '2026-12-12'));
set local role authenticated;

select is((select (v -> 0 ->> 'dayTargetPaise')::bigint || ' ' || (v -> 0 ->> 'dayTargetSet') from t where k = 'one'),
  '1000000 false', 'a day without its own target gets a seventh of the week''s');
select is((select (v -> 1 ->> 'dayTargetPaise')::bigint || ' ' || (v -> 1 ->> 'dayTargetSet') from t where k = 'one'),
  '1500000 true', 'a day with its own target is measured against it');
select is((select (v -> 1 ->> 'dayTargetPaise')::bigint from t where k = 'two'), 800000::bigint,
  'a day target works with no week target');
select is((select v -> 0 ->> 'dayTargetPaise' from t where k = 'two'), null,
  'and other days there have no target');

select is((select (x ->> 'dayTargetPaise')::bigint from jsonb_array_elements(
    public.sales_targets_on('a1000000-0000-0000-0000-000000000000', '2026-12-12')) x
    where x ->> 'outletName' = 'A One'), 1500000::bigint,
  'the dashboard reads the day''s own target');

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000cc"}', true);
select throws_ok($$insert into public.day_targets (org_id, outlet_id, day, target_paise)
  values ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '2026-12-13', 100)$$,
  '42501', null, 'a cashier cannot set a day target');

select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select is((select count(*) from public.day_targets), 0::bigint, 'another business cannot see day targets');

reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select ok(
  exists (select 1 from jsonb_array_elements(
    public.daily_summary('a1000000-0000-0000-0000-000000000000', '2026-12-12') -> 'targets') x
    where x ->> 'outletName' = 'A Two'),
  'the daily summary reports an outlet with only a day target');

select * from finish();
rollback;
