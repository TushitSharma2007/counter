-- Expenses: owners keep the whole business's, managers only their outlets', cashiers none,
-- other businesses nothing; removing keeps the row; profit and loss adds up.
begin;
select plan(10);


insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a9', 'manager-a2@test.local'),
  ('a0000000-0000-0000-0000-0000000000a8', 'manager-a1@test.local'),
  ('a0000000-0000-0000-0000-0000000000a1', 'cashier-a1@test.local'),
  ('b0000000-0000-0000-0000-00000000000b', 'owner-b@test.local');
insert into public.profiles (id, full_name) values
  ('a0000000-0000-0000-0000-00000000000a', 'Owner A'),
  ('a0000000-0000-0000-0000-0000000000a9', 'Manager A2'),
  ('a0000000-0000-0000-0000-0000000000a8', 'Manager A1'),
  ('a0000000-0000-0000-0000-0000000000a1', 'Cashier A1'),
  ('b0000000-0000-0000-0000-00000000000b', 'Owner B');
insert into public.orgs (id, name, slug) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a'),
  ('b1000000-0000-0000-0000-000000000000', 'Org B', 'org-b');
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE'),
  ('a1000000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000000', 'A Two', 'ATWO');
insert into public.memberships (id, org_id, user_id, role, outlet_ids) values
  ('a2000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('a2000000-0000-0000-0000-0000000000a9', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a9', 'manager', '{a1000000-0000-0000-0000-0000000000a2}'),
  ('a2000000-0000-0000-0000-0000000000a8', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a8', 'manager', '{a1000000-0000-0000-0000-0000000000a1}'),
  ('a2000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a1', 'cashier', '{a1000000-0000-0000-0000-0000000000a1}'),
  ('b2000000-0000-0000-0000-00000000000b', 'b1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-00000000000b', 'owner', '{}');
insert into public.devices (id, org_id, outlet_id, code, label, kind, secret_hash, user_id, revoked_at) values
  ('d0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T1', 'Counter', 'counter', encode(extensions.digest('secret-one', 'sha256'), 'hex'), null, null),
  ('d0000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T2', 'Owner A''s phone', 'personal', null, 'a0000000-0000-0000-0000-00000000000a', null),
  ('d0000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T3', 'Stolen', 'counter', encode(extensions.digest('secret-three', 'sha256'), 'hex'), null, now());

-- A bill as @repo/pos-core builds it: one Cold Coffee at ₹149, paid in cash.
create function pg_temp.bill(p_id text, p_device text, p_code text, p_seq int,
                             p_total bigint default 14900, p_paid bigint default 14900, p_outlet text default 'a1000000-0000-0000-0000-0000000000a1')
returns jsonb language sql as $$
  select jsonb_build_object(
    'id', p_id, 'deviceId', p_device, 'outletId', p_outlet, 'financialYear', '2627', 'billSeq', p_seq,
    'billNumber', 'AONE-' || p_code || '/2627/' || lpad(p_seq::text, 6, '0'),
    'businessDate', '2026-11-10', 'createdAt', '2026-11-10T06:00:00Z', 'orderType', 'counter',
    'customerPhone', null,
    'billedBy', jsonb_build_object('membershipId', 'a2000000-0000-0000-0000-0000000000a1', 'name', 'Cashier A1'),
    'tax', jsonb_build_object('gstScheme', 'regular', 'pricesIncludeTax', true, 'rounding', 'bill'),
    'totals', jsonb_build_object('itemTotalPaise', p_total, 'taxablePaise', 14190, 'cgstPaise', 355,
                                 'sgstPaise', 355, 'roundOffPaise', 0, 'totalPaise', p_total),
    'lines', jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid(), 'itemId', null, 'name', 'Cold Coffee', 'variantName', null, 'modifiers', '[]'::jsonb,
      'unitPaise', 14900, 'qty', 1, 'taxRateBp', 500, 'lineTotalPaise', 14900)),
    'payments', jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid(), 'mode', 'cash', 'amountPaise', p_paid, 'tenderedPaise', null))
  );
$$;
grant execute on function pg_temp.bill to anon, authenticated;

-- One ₹149 bill (₹7.10 GST) on 10 Nov.
set local role anon;
select public.upsert_order(pg_temp.bill('01900000-0000-7000-8000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'T1', 1), 'secret-one');
reset role;

set local role authenticated;
-- Owner A: rent for the whole business, milk at A One.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select lives_ok($$insert into public.expenses (id, org_id, outlet_id, spent_on, category, amount_paise, paid_via)
  values ('01900000-0000-7000-8000-0000000000e1', 'a1000000-0000-0000-0000-000000000000', null, '2026-11-10', 'Rent', 5000, 'bank')$$,
  'the owner records a business-wide expense');
select lives_ok($$insert into public.expenses (id, org_id, outlet_id, spent_on, category, amount_paise, paid_via)
  values ('01900000-0000-7000-8000-0000000000e2', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '2026-11-10', 'Milk & dairy', 2000, 'cash')$$,
  'and one for an outlet');

-- Manager A1 runs A One; Manager A2 runs A Two.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a8"}', true);
select is((select count(*) from public.expenses), 1::bigint, 'a manager sees their outlet''s expenses, not business-wide ones');
select lives_ok($$insert into public.expenses (id, org_id, outlet_id, spent_on, category, amount_paise, paid_via)
  values ('01900000-0000-7000-8000-0000000000e3', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '2026-11-10', 'Supplies', 1000, 'upi')$$,
  'and records expenses there');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a9"}', true);
select throws_ok($$insert into public.expenses (id, org_id, outlet_id, spent_on, category, amount_paise, paid_via)
  values ('01900000-0000-7000-8000-0000000000e4', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '2026-11-10', 'Supplies', 1000, 'upi')$$,
  '42501', null, 'but not at an outlet they don''t run');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select is((select count(*) from public.expenses), 0::bigint, 'cashiers see no expenses');
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select is((select count(*) from public.expenses), 0::bigint, 'another business sees none');

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select throws_ok($$delete from public.expenses where id = '01900000-0000-7000-8000-0000000000e3'$$, '42501', null,
  'expenses are never deleted');
update public.expenses set deleted_at = now() where id = '01900000-0000-7000-8000-0000000000e3';
select is((select p ->> 'netSalesPaise' || '/' || (p ->> 'expensesPaise') || '/' || (p ->> 'netProfitPaise')
           from public.profit_and_loss('a1000000-0000-0000-0000-000000000000', '2026-11-01', '2026-11-30') p),
  '14190/7000/7190', 'profit and loss: ₹141.90 sales without GST, ₹70 spent (removed one left out)');
select is((select jsonb_array_length(p -> 'expenseCategories')
           from public.profit_and_loss('a1000000-0000-0000-0000-000000000000', '2026-11-01', '2026-11-30') p),
  2, 'by category');
reset role;

select * from finish();
rollback;
