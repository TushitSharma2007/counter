-- Forgotten drawers: a drawer left open from days ago shows on the owner's status (and doesn't
-- hold the outlet's day back); a late night from yesterday still does. Counters report what they
-- hold; only their own device, and only a sane report.
begin;
select plan(9);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('b0000000-0000-0000-0000-00000000000b', 'owner-b@test.local');
insert into public.profiles (id, full_name) values
  ('a0000000-0000-0000-0000-00000000000a', 'Owner A'),
  ('b0000000-0000-0000-0000-00000000000b', 'Owner B');
insert into public.orgs (id, name, slug, day_close_hour) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a', 4);
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE'),
  ('a1000000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000000', 'A Two', 'ATWO');
insert into public.memberships (id, org_id, user_id, role, outlet_ids) values
  ('a2000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}');
insert into public.devices (id, org_id, outlet_id, code, label, kind, secret_hash, user_id) values
  ('d0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T1', 'Counter', 'counter', encode(extensions.digest('secret-one', 'sha256'), 'hex'), null),
  ('d0000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a2',
   'T2', 'Owner A''s PC', 'personal', null, 'a0000000-0000-0000-0000-00000000000a');

-- A One: a drawer open since three days ago. A Two: one from yesterday (a late night).
create function pg_temp.today() returns date language sql as $$
  select ((now() at time zone 'Asia/Kolkata') - interval '4 hours')::date $$;
grant execute on function pg_temp.today to anon, authenticated;
insert into public.shifts (id, org_id, outlet_id, device_id, business_date, opened_at, opened_by_name, opening_cash_paise) values
  (gen_random_uuid(), 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'd0000000-0000-0000-0000-000000000001', pg_temp.today() - 3, now() - interval '3 days', 'Owner A', 0),
  (gen_random_uuid(), 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a2',
   'd0000000-0000-0000-0000-000000000002', pg_temp.today() - 1, now() - interval '20 hours', 'Owner A', 0);

-- The counter tablet reports with its key; the owner's PC with the owner's login.
set local role anon;
select lives_ok($$ select public.report_device_sync('d0000000-0000-0000-0000-000000000001',
  '{"queued": 2, "failed": 1, "openDay": "2026-12-18", "problems": ["Bill number 5 should be 4."]}', 'secret-one') $$,
  'a counter tablet reports with its key');
select throws_ok($$ select public.report_device_sync('d0000000-0000-0000-0000-000000000001',
  '{"queued": 0, "failed": 0}', 'wrong') $$, '28000', null, 'but not with the wrong key');
select throws_ok($$ select public.report_device_sync('d0000000-0000-0000-0000-000000000002',
  '{"queued": 0, "failed": 0}') $$, '28000', null, 'nor anyone for a personal device');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select throws_ok($$ select public.report_device_sync('d0000000-0000-0000-0000-000000000002',
  '{"queued": -1, "failed": 0}') $$, '22023', null, 'a report must make sense');
select lives_ok($$ select public.report_device_sync('d0000000-0000-0000-0000-000000000002',
  '{"queued": 0, "failed": 0, "openDay": null}') $$, 'the owner''s PC reports with their login');

create temp table st as
  select o from jsonb_array_elements(public.outlet_status('a1000000-0000-0000-0000-000000000000') -> 'outlets') o;
select is((select (o ->> 'day')::date from st where o ->> 'code' = 'AONE'), pg_temp.today(),
  'a drawer forgotten for days doesn''t hold the outlet''s day back');
select is((select o -> 'oldDrawers' -> 0 ->> 'code' from st where o ->> 'code' = 'AONE'), 'T1',
  'it shows as a drawer never closed');
select is((select (o ->> 'day')::date from st where o ->> 'code' = 'ATWO'), pg_temp.today() - 1,
  'a late night from yesterday still keeps its day');
select is((select (o ->> 'syncFailed')::int from st where o ->> 'code' = 'AONE'), 1,
  'what the counter couldn''t send shows too');

select * from finish();
rollback;
