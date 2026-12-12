-- eBill: anyone with the bill's id sees that bill, never the customer's name or number, for 90 days.
begin;
select plan(12);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local');
insert into public.profiles (id, full_name) select id, email from auth.users where email like '%@test.local';
insert into public.orgs (id, name, slug, gstin) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a', '23ABCDE1234F1Z5');
insert into public.outlets (id, org_id, name, code, address, city) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE', 'MP Nagar', 'Bhopal');
insert into public.memberships (org_id, user_id, role, outlet_ids) values
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
create temp table d as select (public.ensure_personal_device('a1000000-0000-0000-0000-0000000000a1', 'Phone') ->> 'deviceId')::uuid as id;
reset role;
-- 1 paid today, 2 void, 3 paid 20 days ago, 4 paid 100 days ago.
insert into public.orders (id, org_id, outlet_id, device_id, financial_year, bill_seq, bill_number, business_date, order_type,
  billed_by_name, gst_scheme, prices_include_tax, tax_rounding, item_total_paise, taxable_paise, cgst_paise, sgst_paise,
  round_off_paise, total_paise, status, voided_at, void_reason, customer_phone, customer_name, created_at)
select ('d0000000-0000-0000-0000-00000000000' || n)::uuid, 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
  d.id, '2627', n, 'AONE-T1/2627/00000' || n, current_date, 'counter', 'Priya', 'regular', true, 'bill', 14900, 14190, 355, 355, 0, 14900,
  (case when n = 2 then 'void' else 'paid' end)::public.order_status, case when n = 2 then now() end,
  case when n = 2 then 'Wrong item' end, '9876543210', 'Asha Verma',
  now() - case n when 3 then interval '20 days' when 4 then interval '100 days' else interval '0' end
from d, generate_series(1, 4) n;
insert into public.order_items (id, org_id, outlet_id, order_id, name, variant_name, unit_paise, qty, tax_rate_bp, line_total_paise, sort) values
  ('e0000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'd0000000-0000-0000-0000-000000000001', 'Veg Puff', null, 4900, 1, 500, 4900, 1),
  ('e0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'd0000000-0000-0000-0000-000000000001', 'Cold Coffee', 'Large', 10000, 1, 500, 10000, 0);
insert into public.payments (id, org_id, outlet_id, order_id, mode, amount_paise, tendered_paise, created_at) values
  ('f0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'd0000000-0000-0000-0000-000000000001', 'cash', 14900, 20000, now());

set local role anon;
select set_config('request.jwt.claims', '', true);
create temp table e as select public.ebill_for('d0000000-0000-0000-0000-000000000001') as j;
select is((select j ->> 'shop' from e), 'Org A', 'the page shows whose bill it is');
select is((select j ->> 'gstin' from e), '23ABCDE1234F1Z5', 'with the GSTIN');
select is((select j -> 'bill' ->> 'billNumber' from e), 'AONE-T1/2627/000001', 'and the bill number');
select is((select jsonb_path_query_array(j, '$.bill.lines[*].name') from e), '["Cold Coffee","Veg Puff"]'::jsonb, 'items in the order they were billed');
select is((select j -> 'bill' -> 'payments' -> 0 ->> 'tenderedPaise' from e), '20000', 'and how it was paid');
select ok((select j::text not like '%9876543210%' and j::text not like '%Asha%' from e), 'never the customer''s number or name');
select is((select (j ->> 'canRate')::boolean from e), true, 'a fresh bill can be rated from it');
select is(public.ebill_for('d0000000-0000-0000-0000-000000000002') ->> 'voidReason', 'Wrong item', 'a void bill says it was voided');
select is((public.ebill_for('d0000000-0000-0000-0000-000000000003') ->> 'canRate')::boolean, false, 'after two weeks it can''t be rated');
select isnt(public.ebill_for('d0000000-0000-0000-0000-000000000003'), null, 'but is still there');
select is(public.ebill_for('d0000000-0000-0000-0000-000000000004'), null, 'gone after 90 days');
select is(public.ebill_for('d0000000-0000-0000-0000-000000000009'), null, 'an unknown bill says nothing');

select * from finish();
rollback;
