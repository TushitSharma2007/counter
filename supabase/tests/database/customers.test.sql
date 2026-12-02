-- Customers: visits and spend from bills, groups (new / regular / lapsed), search, names kept by
-- owners and managers; a cashier can look up only the number they typed.
begin;
select plan(11);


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

-- 9876543210 came three times (recently): regular. 9123456780 came once, long ago: lapsed.
create function pg_temp.visit(p_id text, p_seq int, p_phone text, p_day date)
returns jsonb language sql as $$
  select jsonb_set(jsonb_set(pg_temp.bill(p_id, 'd0000000-0000-0000-0000-000000000001', 'T1', p_seq),
    '{customerPhone}', to_jsonb(p_phone)), '{businessDate}', to_jsonb(p_day::text));
$$;
grant execute on function pg_temp.visit to anon, authenticated;

set local role anon;
select public.upsert_order(pg_temp.visit('01900000-0000-7000-8000-000000000001', 1, '9876543210',
  (now() at time zone 'Asia/Kolkata')::date - 50), 'secret-one');
select public.upsert_order(pg_temp.visit('01900000-0000-7000-8000-000000000002', 2, '9876543210',
  (now() at time zone 'Asia/Kolkata')::date - 20), 'secret-one');
select public.upsert_order(pg_temp.visit('01900000-0000-7000-8000-000000000003', 3, '9876543210',
  (now() at time zone 'Asia/Kolkata')::date - 2), 'secret-one');
select public.upsert_order(pg_temp.visit('01900000-0000-7000-8000-000000000004', 4, '9123456780',
  (now() at time zone 'Asia/Kolkata')::date - 90), 'secret-one');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select lives_ok($$insert into public.customers (org_id, phone, name) values ('a1000000-0000-0000-0000-000000000000', '9876543210', 'Meera Iyer')$$,
  'the owner names a customer');
select is((select public.customer_list('a1000000-0000-0000-0000-000000000000') -> 'customers' -> 0 ->> 'name'),
  'Meera Iyer', 'the most recent customer first, with their name');
select is((select public.customer_list('a1000000-0000-0000-0000-000000000000') -> 'customers' -> 0 ->> 'segment'),
  'regular', 'three visits in 60 days: regular');
select is((select public.customer_list('a1000000-0000-0000-0000-000000000000', null, 'lapsed') -> 'customers' -> 0 ->> 'phone'),
  '9123456780', 'no visit for 45 days: lapsed');
select is((select (public.customer_list('a1000000-0000-0000-0000-000000000000', 'meera') ->> 'total')::int),
  1, 'search by name');
select is((select (public.customer_list('a1000000-0000-0000-0000-000000000000', '91234') ->> 'total')::int),
  1, 'search by part of the number');

-- A cashier can look up the one number typed, but not list customers.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select is((select public.customer_lookup('a1000000-0000-0000-0000-000000000000', '9876543210') ->> 'name'),
  'Meera Iyer', 'a cashier sees the name of the number they typed');
select is((select public.customer_lookup('a1000000-0000-0000-0000-000000000000', '9876543210') ->> 'visits'),
  '3', 'and how often they come');
select is((select count(*) from public.customers), 0::bigint, 'but cannot list customers');
select throws_ok($$insert into public.customers (org_id, phone, name) values ('a1000000-0000-0000-0000-000000000000', '9000000000', 'X')$$,
  '42501', null, 'nor add them');

select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select throws_ok($$select public.customer_lookup('a1000000-0000-0000-0000-000000000000', '9876543210')$$,
  '42501', null, 'another business cannot look anyone up');
reset role;

select * from finish();
rollback;
