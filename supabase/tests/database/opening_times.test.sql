-- Opening on time: the first drawer opened on a business day against the outlet's set opening
-- time, the last drawer closed against its closing time (after midnight too), shown to the
-- outlet's staff, in the sheet export and in the daily summary. Other businesses can't read it.
begin;
select plan(11);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('b0000000-0000-0000-0000-00000000000b', 'owner-b@test.local');
insert into public.profiles (id, full_name) values
  ('a0000000-0000-0000-0000-00000000000a', 'Owner A'),
  ('b0000000-0000-0000-0000-00000000000b', 'Owner B');
insert into public.orgs (id, name, slug) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a'),
  ('b1000000-0000-0000-0000-000000000000', 'Org B', 'org-b');
insert into public.outlets (id, org_id, name, code, opens_at, closes_at) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE', '09:00', '23:00'),
  ('a1000000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000000', 'A Two', 'ATWO', null, '01:00');
insert into public.memberships (id, org_id, user_id, role, outlet_ids) values
  ('a2000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('b2000000-0000-0000-0000-00000000000b', 'b1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-00000000000b', 'owner', '{}');
insert into public.devices (id, org_id, outlet_id, code, label, kind, secret_hash) values
  ('d0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T1', 'Counter', 'counter', encode(extensions.digest('one', 'sha256'), 'hex')),
  ('d0000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T2', 'Counter 2', 'counter', encode(extensions.digest('two', 'sha256'), 'hex')),
  ('d0000000-0000-0000-0000-000000000009', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a2',
   'T1', 'A Two counter', 'counter', encode(extensions.digest('nine', 'sha256'), 'hex'));

-- 1 Dec at A One: Ravi opens at 9:12 (12 min late), Asha's drawer is the last closed, at 10:50 pm
-- (10 min early). 2 Dec: opened at 8:50, still open. A Two closes at 1:20 am the night after.
insert into public.shifts (id, org_id, outlet_id, device_id, business_date, opened_at, opened_by_name,
  opening_cash_paise, closed_at, closed_by_name, counted_cash_paise) values
  ('50000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'd0000000-0000-0000-0000-000000000001', '2026-12-01', '2026-12-01 09:12:40+05:30', 'Ravi', 0,
   '2026-12-01 22:40+05:30', 'Ravi', 0),
  ('50000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'd0000000-0000-0000-0000-000000000002', '2026-12-01', '2026-12-01 09:30+05:30', 'Asha', 0,
   '2026-12-01 22:50+05:30', 'Asha', 0),
  ('50000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'd0000000-0000-0000-0000-000000000001', '2026-12-02', '2026-12-02 08:50+05:30', 'Ravi', 0, null, null, null),
  ('50000000-0000-0000-0000-000000000009', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a2',
   'd0000000-0000-0000-0000-000000000009', '2026-12-01', '2026-12-01 10:00+05:30', 'Meena', 0,
   '2026-12-02 01:20+05:30', 'Meena', 0);

create temp table t (k text, v jsonb);
grant all on t to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
insert into t values
  ('one', public.outlet_timings('a1000000-0000-0000-0000-0000000000a1', '2026-12-01', '2026-12-02')),
  ('two', public.outlet_timings('a1000000-0000-0000-0000-0000000000a2', '2026-12-01', '2026-12-02'));

select is((select (v -> 0 ->> 'lateMinutes')::int from t where k = 'one'), 12, 'opened 12 minutes late');
select is((select v -> 0 ->> 'openedBy' from t where k = 'one'), 'Ravi', 'the first drawer opened the day');
select is((select (v -> 0 ->> 'closeMinutes')::int from t where k = 'one'), -10, 'closed 10 minutes early');
select is((select v -> 0 ->> 'closedBy' from t where k = 'one'), 'Asha', 'the last drawer closed the day');
select is((select (v -> 1 ->> 'lateMinutes')::int from t where k = 'one'), 0, 'opening early is on time');
select ok((select v -> 1 -> 'closedAt' = 'null'::jsonb from t where k = 'one'), 'a day with a drawer open is not closed');
select is((select (v -> 0 ->> 'closeMinutes')::int from t where k = 'two'), 20,
  'a 1 am close is the night after: 20 minutes late');
select ok((select v -> 0 -> 'lateMinutes' = 'null'::jsonb from t where k = 'two'), 'no opening time, nothing measured');
select throws_ok($$select public.outlet_timings('a1000000-0000-0000-0000-0000000000a1', '2026-01-01', '2026-12-01')$$,
  '22023', null, 'up to three months at a time');

select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select throws_ok($$select public.outlet_timings('a1000000-0000-0000-0000-0000000000a1', '2026-12-01', '2026-12-02')$$,
  '42501', null, 'another business cannot read the timings');

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select is((select jsonb_agg(x ->> 'outletName' order by x ->> 'outletName')
  from jsonb_array_elements(public.daily_summary('a1000000-0000-0000-0000-000000000000', '2026-12-01') -> 'timings') x),
  '["A One", "A Two"]'::jsonb, 'the daily summary has each outlet with a set time');

select * from finish();
rollback;
