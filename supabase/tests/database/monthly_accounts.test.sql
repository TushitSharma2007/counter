-- Monthly accounts for the CA: a month's sales, discounts, GST, purchases, expenses, drawings,
-- drawer cash and stock at cost; November's closing stock is December's opening; what the owner
-- typed carries forward (drawings don't); fixed assets count until sold. Only owners see it.
begin;
select plan(14);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000cc', 'manager-a@test.local'),
  ('b0000000-0000-0000-0000-00000000000b', 'owner-b@test.local');
insert into public.profiles (id, full_name) values
  ('a0000000-0000-0000-0000-00000000000a', 'Owner A'),
  ('a0000000-0000-0000-0000-0000000000cc', 'Manager A'),
  ('b0000000-0000-0000-0000-00000000000b', 'Owner B');
insert into public.orgs (id, name, slug) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a'),
  ('b1000000-0000-0000-0000-000000000000', 'Org B', 'org-b');
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE');
insert into public.memberships (id, org_id, user_id, role, outlet_ids) values
  ('a2000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('a2000000-0000-0000-0000-0000000000cc', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000cc', 'manager',
   '{a1000000-0000-0000-0000-0000000000a1}'),
  ('b2000000-0000-0000-0000-00000000000b', 'b1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-00000000000b', 'owner', '{}');
insert into public.devices (id, org_id, outlet_id, code, label, kind, secret_hash) values
  ('d0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T1', 'Counter', 'counter', encode(extensions.digest('one', 'sha256'), 'hex'));

-- Stock: 10 kg beans at ₹1/g in November; 4 kg sold in November, 2 kg more bought at ₹1.50/g on
-- 3 Dec. Nov closing = 6,000 g x ₹1 = ₹6,000; Dec closing = 8,000 g x ₹1.50 = ₹12,000.
insert into public.raw_materials (id, org_id, name, unit, cost_paise_per_unit) values
  ('e0000000-0000-0000-0000-0000000000b1', 'a1000000-0000-0000-0000-000000000000', 'Beans', 'g', 100);
insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise, business_date) values
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'e0000000-0000-0000-0000-0000000000b1', 'opening', 10000, 100, '2026-11-01'),
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'e0000000-0000-0000-0000-0000000000b1', 'sale', -4000, 100, '2026-11-20'),
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'e0000000-0000-0000-0000-0000000000b1', 'purchase', 2000, 150, '2026-12-03');
insert into public.purchases (org_id, outlet_id, invoice_ref, purchased_on, total_paise) values
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'INV-1', '2026-12-03', 300000);

-- December: two bills, ₹1,050 (₹50 off, ₹50 GST) cash and ₹2,100 UPI (₹100 GST).
insert into public.orders (id, org_id, outlet_id, device_id, financial_year, bill_seq, bill_number, business_date, order_type,
  billed_by_name, gst_scheme, prices_include_tax, tax_rounding, item_total_paise, taxable_paise, cgst_paise, sgst_paise,
  round_off_paise, total_paise, discount_paise, status, created_at) values
  ('0d000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'd0000000-0000-0000-0000-000000000001', '2627', 1, 'AONE-T1/2627/000001', '2026-12-05', 'counter', 'Ravi', 'regular', true, 'bill',
   110000, 100000, 2500, 2500, 0, 105000, 5000, 'paid', '2026-12-05 12:00+05:30'),
  ('0d000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'd0000000-0000-0000-0000-000000000001', '2627', 2, 'AONE-T1/2627/000002', '2026-12-06', 'counter', 'Ravi', 'regular', true, 'bill',
   210000, 200000, 5000, 5000, 0, 210000, 0, 'paid', '2026-12-06 12:00+05:30');
insert into public.payments (id, org_id, outlet_id, order_id, mode, amount_paise, created_at) values
  (gen_random_uuid(), 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '0d000000-0000-0000-0000-000000000001', 'cash', 105000, now()),
  (gen_random_uuid(), 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '0d000000-0000-0000-0000-000000000002', 'upi', 210000, now());

-- Expenses: rent ₹10,000 and milk ₹500 (a deleted ₹999 doesn't count).
insert into public.expenses (id, org_id, outlet_id, spent_on, category, amount_paise, paid_via, deleted_at) values
  (gen_random_uuid(), 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '2026-12-01', 'Rent', 1000000, 'upi', null),
  (gen_random_uuid(), 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '2026-12-02', 'Milk & dairy', 50000, 'cash', null),
  (gen_random_uuid(), 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '2026-12-02', 'Milk & dairy', 99900, 'cash', now());

-- The drawer: closed on 6 Dec with ₹2,600 counted; the owner took ₹500 from it.
insert into public.shifts (id, org_id, outlet_id, device_id, business_date, opened_at, opened_by_name,
  opening_cash_paise, closed_at, closed_by_name, counted_cash_paise) values
  ('50000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'd0000000-0000-0000-0000-000000000001', '2026-12-06', '2026-12-06 09:00+05:30', 'Ravi', 200000,
   '2026-12-06 22:00+05:30', 'Ravi', 260000);
insert into public.cash_movements (id, org_id, outlet_id, shift_id, kind, purpose, amount_paise, reason, by_name, created_at) values
  (gen_random_uuid(), 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-000000000001',
   'out', 'withdrawal', 50000, 'Owner took cash', 'Ravi', '2026-12-06 15:00+05:30');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
-- What the owner typed: bank ₹50,000 and capital in November, drawings ₹1,000 in November.
insert into public.account_entries (org_id, outlet_id, month, bank_paise, capital_paise, drawings_paise) values
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '2026-11-01', 5000000, 85000000, 100000);
insert into public.fixed_assets (org_id, outlet_id, name, bought_on, cost_paise, sold_on) values
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'Espresso machine', '2026-11-10', 15000000, null),
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'Old fridge', '2026-11-10', 2000000, '2026-12-02');
reset role;

create temp table t (k text, v jsonb);
insert into t values
  ('nov', private.month_accounts('a1000000-0000-0000-0000-0000000000a1', '2026-11-01', '2026-12-31')),
  ('dec', private.month_accounts('a1000000-0000-0000-0000-0000000000a1', '2026-12-01', '2026-12-31'));
create function pg_temp.n(p_k text, p_path text[]) returns bigint language sql as $$
  select (v #>> p_path)::bigint from t where k = p_k;
$$;

select is(pg_temp.n('nov', '{closingStockPaise}'), 600000::bigint, 'November closes with ₹6,000 of stock');
select is(pg_temp.n('dec', '{openingStockPaise}'), pg_temp.n('nov', '{closingStockPaise}'),
  'December opens with November''s closing stock');
select is(pg_temp.n('dec', '{closingStockPaise}'), 1200000::bigint, 'stock at the last price paid');
select is(pg_temp.n('dec', '{billsPaise}') || '/' || pg_temp.n('dec', '{discountPaise}') || '/' || pg_temp.n('dec', '{gstPaise}'),
  '315000/5000/15000', 'bills, discounts and GST');
select is(pg_temp.n('dec', '{purchasesPaise}'), 300000::bigint, 'purchases from the register');
select is((select v -> 'expenses' from t where k = 'dec'),
  '[{"category": "Milk & dairy", "amountPaise": 50000}, {"category": "Rent", "amountPaise": 1000000}]'::jsonb,
  'expenses by category, deleted ones left out');
select is(pg_temp.n('dec', '{drawerDrawingsPaise}') || '/' || pg_temp.n('dec', '{cashInHandPaise}'), '50000/260000',
  'the owner''s cash from the drawer, and the drawer counted at the last close');
select is(pg_temp.n('dec', '{entries,bankPaise}') || '/' || pg_temp.n('dec', '{entries,capitalPaise}'), '5000000/85000000',
  'balances typed in November carry into December');
select ok((select v #> '{entries,drawingsPaise}' = 'null'::jsonb from t where k = 'dec'),
  'drawings are for their own month only');
select is(pg_temp.n('nov', '{fixedAssetsPaise}') || '/' || pg_temp.n('dec', '{fixedAssetsPaise}'), '17000000/15000000',
  'a fixed asset counts until it is sold');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select is((select (public.outlet_accounts_export('a1000000-0000-0000-0000-0000000000a1') -> 'months' -> 0 ->> 'month')),
  '2026-11-01', 'the workbook starts at the outlet''s first month');

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000cc"}', true);
select is((select count(*) from public.account_entries), 0::bigint, 'a manager can''t read the accounts');
select throws_ok($$select public.outlet_accounts_export('a1000000-0000-0000-0000-0000000000a1')$$,
  '42501', null, 'nor export them');

select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select throws_ok($$insert into public.fixed_assets (org_id, outlet_id, name, bought_on, cost_paise)
  values ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'Sneaky', '2026-12-01', 100)$$,
  '42501', null, 'another business can''t add to them');

select * from finish();
rollback;
