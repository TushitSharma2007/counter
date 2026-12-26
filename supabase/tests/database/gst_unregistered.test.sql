-- A café with no GST registration: the setting is accepted on the business and on its bills.
begin;
select plan(4);

insert into public.orgs (id, name, slug, gst_scheme) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a', 'unregistered');
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE');
insert into public.devices (id, org_id, outlet_id, code, label, kind, secret_hash) values
  ('b1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000',
   'a1000000-0000-0000-0000-0000000000a1', 'T1', 'Counter', 'counter', 'x');

select is((select gst_scheme from public.orgs where id = 'a1000000-0000-0000-0000-000000000000'),
  'unregistered', 'a business can be not registered for GST');

select lives_ok($$
  insert into public.orders (id, org_id, outlet_id, device_id, financial_year, bill_seq, bill_number, business_date,
    order_type, billed_by_name, gst_scheme, prices_include_tax, tax_rounding, item_total_paise, taxable_paise,
    cgst_paise, sgst_paise, round_off_paise, total_paise, status, created_at)
  values ('d0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000',
    'a1000000-0000-0000-0000-0000000000a1', 'b1000000-0000-0000-0000-000000000001', '2627', 1,
    'AONE-T1/2627/000001', current_date, 'counter', 'Priya', 'unregistered', true, 'bill', 14900, 14900,
    0, 0, 0, 14900, 'paid', now())
$$, 'its bills are saved as not registered');

select throws_ok($$ update public.orgs set gst_scheme = 'none' where id = 'a1000000-0000-0000-0000-000000000000' $$,
  '23514', null, 'anything else is still refused on the business');

select throws_ok($$ update public.orders set gst_scheme = 'none' where id = 'd0000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'and on a bill');

select * from finish();
rollback;
