-- Feedback: anyone with the bill's id rates it once; only that business's owner and managers read it.
begin;
select plan(13);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a1', 'cashier-a@test.local'),
  ('b0000000-0000-0000-0000-00000000000b', 'owner-b@test.local');
insert into public.profiles (id, full_name) select id, email from auth.users where email like '%@test.local';
insert into public.orgs (id, name, slug) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a'),
  ('b1000000-0000-0000-0000-000000000000', 'Org B', 'org-b');
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE');
insert into public.memberships (org_id, user_id, role, outlet_ids) values
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a1', 'cashier', '{a1000000-0000-0000-0000-0000000000a1}'),
  ('b1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-00000000000b', 'owner', '{}');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
create temp table d as select (public.ensure_personal_device('a1000000-0000-0000-0000-0000000000a1', 'Phone') ->> 'deviceId')::uuid as id;
reset role;
insert into public.orders (id, org_id, outlet_id, device_id, financial_year, bill_seq, bill_number, business_date, order_type,
  billed_by_name, gst_scheme, prices_include_tax, tax_rounding, item_total_paise, taxable_paise, cgst_paise, sgst_paise,
  round_off_paise, total_paise, status, voided_at, created_at)
select ('d0000000-0000-0000-0000-00000000000' || n)::uuid, 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
  d.id, '2627', n, 'AONE-T1/2627/00000' || n, current_date, 'counter', 'Owner', 'regular', true, 'bill', 10000, 9524, 238, 238, 0, 10000,
  (case when n = 2 then 'void' else 'paid' end)::public.order_status, case when n = 2 then now() end,
  now() - case when n = 3 then interval '20 days' else interval '0' end
from d, generate_series(1, 3) n;

set local role anon;
select set_config('request.jwt.claims', '', true);
select is(public.feedback_for('d0000000-0000-0000-0000-000000000001'), '{"shop":"Org A","outlet":"A One","given":false}'::jsonb, 'the page learns the shop and nothing else');
select is(public.feedback_for('d0000000-0000-0000-0000-000000000009'), null, 'an unknown bill says nothing');
select is(public.feedback_for('d0000000-0000-0000-0000-000000000002'), null, 'nor does a void one');
select is(public.give_feedback('d0000000-0000-0000-0000-000000000001', 4, '  Lovely chai  '), true, 'a customer rates the bill');
select is(public.give_feedback('d0000000-0000-0000-0000-000000000001', 1, 'again'), false, 'only once');
select throws_ok($$select public.give_feedback('d0000000-0000-0000-0000-000000000003', 5)$$, 'P0002', null, 'not weeks later');
select throws_ok($$select public.give_feedback('d0000000-0000-0000-0000-000000000001', 6)$$, '22023', null, '1 to 5 only');
select throws_ok($$select * from public.feedback$$, '42501', null, 'the public reads no feedback');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select is((select comment from public.feedback), 'Lovely chai', 'the owner reads it');
select is(public.feedback_report('a1000000-0000-0000-0000-000000000000', current_date - 30, current_date) -> 'counts', '[0,0,0,1,0]'::jsonb, 'and sees the ratings counted');
select throws_ok($$insert into public.feedback (order_id, org_id, outlet_id, rating) values ('d0000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 5)$$, '42501', null, 'but can''t write their own');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select is((select count(*) from public.feedback), 0::bigint, 'a cashier doesn''t see it');
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select is((select count(*) from public.feedback), 0::bigint, 'nor does another business');

select * from finish();
rollback;
