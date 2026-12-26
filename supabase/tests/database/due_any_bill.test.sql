-- Put any paid bill on due: a bill with no customer number goes on due with the name and number
-- given with the change; a bad number is refused; a bill that has a number keeps it.
begin;
select plan(6);

insert into auth.users (id, email) values ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local');
insert into public.profiles (id, full_name) values ('a0000000-0000-0000-0000-00000000000a', 'Owner A');
insert into public.orgs (id, name, slug, gst_scheme) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a', 'unregistered');
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE');
insert into public.memberships (id, org_id, user_id, role, outlet_ids) values
  ('a2000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000000',
   'a0000000-0000-0000-0000-00000000000a', 'owner', '{}');
insert into public.devices (id, org_id, outlet_id, code, label, kind, secret_hash) values
  ('d0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T1', 'Counter', 'counter', encode(extensions.digest('secret-one', 'sha256'), 'hex'));

-- Two ₹149 cash bills: 1 with no number, 2 with one.
insert into public.orders (id, org_id, outlet_id, device_id, financial_year, bill_seq, bill_number, business_date,
  order_type, billed_by_name, gst_scheme, prices_include_tax, tax_rounding, item_total_paise, taxable_paise,
  cgst_paise, sgst_paise, round_off_paise, total_paise, status, customer_phone, customer_name, created_at)
select ('01940000-0000-7000-8000-00000000000' || n)::uuid, 'a1000000-0000-0000-0000-000000000000',
  'a1000000-0000-0000-0000-0000000000a1', 'd0000000-0000-0000-0000-000000000001', '2627', n,
  'AONE-T1/2627/00000' || n, current_date, 'dine_in', 'Owner A', 'unregistered', true, 'bill', 14900, 14900,
  0, 0, 0, 14900, 'paid', case when n = 2 then '9826012345' end, case when n = 2 then 'Ravi Verma' end, now()
from generate_series(1, 2) n;
insert into public.payments (id, org_id, outlet_id, order_id, mode, amount_paise, created_at)
select gen_random_uuid(), 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
  ('01940000-0000-7000-8000-00000000000' || n)::uuid, 'cash', 14900, now()
from generate_series(1, 2) n;

create function pg_temp.to_due(p_order text, p_customer jsonb) returns jsonb language sql as $$
  select public.change_payments(jsonb_build_object('orderId', p_order,
    'deviceId', 'd0000000-0000-0000-0000-000000000001', 'reason', 'Will pay later',
    'approvedBy', 'a2000000-0000-0000-0000-00000000000a', 'customer', p_customer,
    'payments', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'mode', 'due', 'amountPaise', 14900))),
    'secret-one');
$$;
grant execute on function pg_temp.to_due(text, jsonb) to anon;

set local role anon;
select throws_ok($$select pg_temp.to_due('01940000-0000-7000-8000-000000000001', null)$$,
  '22023', null, 'a bill with no number can''t go on due without one');
select throws_ok($$select pg_temp.to_due('01940000-0000-7000-8000-000000000001',
  '{"phone": "12345", "name": "Asha"}')$$, '22023', null, 'a bad number is refused');
select is(pg_temp.to_due('01940000-0000-7000-8000-000000000001',
  '{"phone": "9893011111", "name": " Asha Verma "}') ->> 'status', 'changed',
  'with a name and number it goes on due');
select is(pg_temp.to_due('01940000-0000-7000-8000-000000000002',
  '{"phone": "9893022222", "name": "Someone else"}') ->> 'status', 'changed',
  'a bill that has a number goes on due too');
reset role;

select is((select customer_phone || ' ' || customer_name || ' ' || (select mode::text from public.payments where order_id = o.id)
             || ' ' || (select name from public.customers where org_id = o.org_id and phone = o.customer_phone)
           from public.orders o where id = '01940000-0000-7000-8000-000000000001'),
  '9893011111 Asha Verma due Asha Verma', 'the bill and the customers list carry who it is on');
select is((select customer_phone from public.orders where id = '01940000-0000-7000-8000-000000000002'),
  '9826012345', 'a bill keeps the number it was billed with');

select * from finish();
rollback;
