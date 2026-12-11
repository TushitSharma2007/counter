-- Google Sheets, one per outlet: what goes in, who sees it, which outlets are due, the Google account.
begin;
select plan(16);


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

-- One cash bill today (the export covers last month and this month so far).
create temp table today as select ((now() at time zone 'Asia/Kolkata') - interval '4 hours')::date as d;
grant select on today to anon, authenticated, service_role;
set local role anon;
select public.upsert_order(jsonb_set(jsonb_set(pg_temp.bill('01900000-0000-7000-8000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'T1', 1),
  '{businessDate}', to_jsonb((select d from today)::text)), '{lines,0,variantName}', '"Large"'), 'secret-one');
reset role;

create temp table x (rep jsonb);
grant all on x to authenticated;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
insert into x select public.outlet_sheet_export('a1000000-0000-0000-0000-0000000000a1');
reset role;

select is((select (rep -> 'days' -> 0) - 'day'::text from x),
  '{"bills": 1, "salesPaise": 14900, "cashPaise": 14900, "upiPaise": 0, "cardPaise": 0,
    "onlinePaise": 0, "duePaise": 0, "advancePaise": 0, "duesReceivedPaise": 0, "discountPaise": 0, "taxPaise": 710,
    "voids": 0, "voidPaise": 0, "expensesPaise": 0}'::jsonb,
  'a row per day with something in it');
select is((select jsonb_array_length(rep -> 'days') from x), 1, 'quiet days are left out');
select is((select (rep -> 'items' -> 0) - 'day'::text from x),
  '{"item": "Cold Coffee", "size": "Large", "qty": 1, "netPaise": 14900}'::jsonb, 'items by day');
select is((select (rep -> 'categories' -> 0) - 'day'::text from x),
  '{"category": "Other", "bills": 1, "qty": 1, "netPaise": 14900}'::jsonb, 'categories by day');
select ok((select (rep ->> 'from')::date <= (select d from today) and (rep ->> 'to')::date = (select d from today)
  and rep ->> 'outletName' = 'A One' from x), 'covers last month to today, for that outlet');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a8"}', true);
select throws_ok($$select public.outlet_sheet_export('a1000000-0000-0000-0000-0000000000a1')$$, '42501', null,
  'a manager can''t export');
select throws_ok($$select * from public.sheet_jobs(25, 'a1000000-0000-0000-0000-000000000000')$$, '42501', null,
  'nor update the sheets');
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select throws_ok($$select public.outlet_sheet_export('a1000000-0000-0000-0000-0000000000a1')$$, '42501', null,
  'another café can''t either');
select throws_ok($$select public.google_account_get()$$, '42501', null, 'owners never see the Google account');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select throws_ok($$select * from public.sheet_jobs()$$, '42501', null, 'the hourly list is the server''s');
select is((select array_agg(outlet_name order by outlet_name) from public.sheet_jobs(25, 'a1000000-0000-0000-0000-000000000000')),
  '{"A One","A Two"}'::text[], 'the owner updates every outlet');
select is((select owner_emails from public.sheet_jobs(25, 'a1000000-0000-0000-0000-000000000000') limit 1),
  '{owner-a@test.local}'::text[], 'shared with the owners only');
reset role;

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is((select count(*) from public.sheet_jobs() where org_id = 'a1000000-0000-0000-0000-000000000000'),
  2::bigint, 'outlets without a sheet are due');
insert into public.org_sheets (org_id, folder_id) values ('a1000000-0000-0000-0000-000000000000', 'folder1234567890');
insert into public.outlet_sheets (outlet_id, org_id, spreadsheet_id, last_attempt_at) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789', now());
select is((select array_agg(outlet_name) from public.sheet_jobs() where org_id = 'a1000000-0000-0000-0000-000000000000'),
  '{"A Two"}'::text[], 'not again within the hour');
select public.google_account_save('{"email":"seller@gmail.com","clientId":"client-1234","clientSecret":"secret-1","refreshToken":"refresh-1234567"}');
select public.google_account_save('{"email":"other@gmail.com","clientId":"client-1234","clientSecret":"secret-1","refreshToken":"refresh-7654321"}');
select is((select count(*) from public.outlet_sheets), 0::bigint, 'another Google account starts the sheets again');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select throws_ok($$insert into public.outlet_sheets (outlet_id, org_id) values
  ('a1000000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000000')$$, '42501', null,
  'owners can''t write sheet rows');
reset role;

select * from finish();
rollback;
