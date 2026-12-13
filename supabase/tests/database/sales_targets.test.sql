-- Weekly sales target: only owners set it, only for a week starting on Sunday; each day is
-- measured against a seventh of it and the week so far against all of it; a week with no target
-- keeps the last one; the sheet export and daily summary carry it. Other businesses can't see it.
begin;
select plan(12);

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
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE');
insert into public.memberships (id, org_id, user_id, role, outlet_ids) values
  ('a2000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('a2000000-0000-0000-0000-0000000000cc', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000cc', 'cashier',
   '{a1000000-0000-0000-0000-0000000000a1}'),
  ('b2000000-0000-0000-0000-00000000000b', 'b1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-00000000000b', 'owner', '{}');
insert into public.devices (id, org_id, outlet_id, code, label, kind, secret_hash) values
  ('d0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T1', 'Counter', 'counter', encode(extensions.digest('one', 'sha256'), 'hex'));

-- Bills: Sun 6 Dec ₹3,000; Mon 7 Dec ₹12,000 (₹2,000 of it void); Mon 14 Dec ₹5,000.
insert into public.orders (id, org_id, outlet_id, device_id, financial_year, bill_seq, bill_number, business_date, order_type,
  billed_by_name, gst_scheme, prices_include_tax, tax_rounding, item_total_paise, taxable_paise, cgst_paise, sgst_paise,
  round_off_paise, total_paise, status, voided_at, created_at)
select gen_random_uuid(), 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
  'd0000000-0000-0000-0000-000000000001', '2627', n, 'AONE-T1/2627/00000' || n, b.day, 'counter', 'Ravi', 'regular', true,
  'bill', b.paise, b.paise, 0, 0, 0, b.paise, b.status::public.order_status, case when b.status = 'void' then now() end,
  b.day + time '12:00'
from (values (1, '2026-12-06'::date, 300000, 'paid'), (2, '2026-12-07', 1000000, 'paid'),
             (3, '2026-12-07', 200000, 'void'), (4, '2026-12-14', 500000, 'paid')) b(n, day, paise, status);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select throws_ok($$insert into public.sales_targets (org_id, outlet_id, week_start, target_paise)
  values ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '2026-12-07', 7000000)$$,
  '23514', null, 'a week starts on Sunday');
select lives_ok($$insert into public.sales_targets (org_id, outlet_id, week_start, target_paise)
  values ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '2026-12-06', 7000000)$$,
  'the owner sets ₹70,000 for the week of 6 Dec');

create temp table t (k text, v jsonb);
grant all on t to authenticated;
reset role;
insert into t values ('days', private.target_days('a1000000-0000-0000-0000-0000000000a1', '2026-12-06', '2026-12-14'));
set local role authenticated;

select is((select (v -> 1 ->> 'dayTargetPaise')::bigint from t where k = 'days'), 1000000::bigint,
  'a day''s target is a seventh of the week''s');
select is((select (v -> 1 ->> 'salesPaise')::bigint from t where k = 'days'), 1000000::bigint,
  'Monday sold ₹10,000 (the void does not count)');
select is((select (v -> 1 ->> 'weekSalesPaise')::bigint from t where k = 'days'), 1300000::bigint,
  'the week so far is Sunday and Monday');
select is((select (v -> 8 ->> 'weekTargetPaise')::bigint || ' ' || (v -> 8 ->> 'setThisWeek') from t where k = 'days'),
  '7000000 false', 'a week with no target keeps the last one');
select is((select (v -> 8 ->> 'weekSalesPaise')::bigint from t where k = 'days'), 500000::bigint,
  'a new week starts again from Sunday');

select is((select (x ->> 'weekSalesPaise')::bigint from jsonb_array_elements(
    public.sales_targets_on('a1000000-0000-0000-0000-000000000000', '2026-12-07')) x), 1300000::bigint,
  'the dashboard reads the week so far');

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000cc"}', true);
select throws_ok($$insert into public.sales_targets (org_id, outlet_id, week_start, target_paise)
  values ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '2026-12-13', 100)$$,
  '42501', null, 'a cashier cannot set the target');

select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select is((select count(*) from public.sales_targets), 0::bigint, 'another business cannot see the target');
select throws_ok($$insert into public.sales_targets (org_id, outlet_id, week_start, target_paise)
  values ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '2026-12-13', 100)$$,
  '42501', null, 'nor set one');

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select is((select (x ->> 'salesPaise')::bigint from jsonb_array_elements(
    public.daily_summary('a1000000-0000-0000-0000-000000000000', '2026-12-07') -> 'targets') x), 1000000::bigint,
  'the daily summary has the day against the target');

select * from finish();
rollback;
