-- Day close v2: note counts kept and checked, cash movements say what they were (a drawer expense
-- also lands in Expenses), UPI and card counted at close, POS against actual in the log book, and
-- a locked subscription never stops the drawer or a bill.
begin;
select plan(15);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a1', 'cashier-a1@test.local');
insert into public.profiles (id, full_name) values
  ('a0000000-0000-0000-0000-00000000000a', 'Owner A'),
  ('a0000000-0000-0000-0000-0000000000a1', 'Cashier A1');
insert into public.orgs (id, name, slug) values ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a');
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE');
insert into public.memberships (id, org_id, user_id, role, outlet_ids) values
  ('a2000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('a2000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a1', 'cashier', '{a1000000-0000-0000-0000-0000000000a1}');
insert into public.devices (id, org_id, outlet_id, code, label, kind, secret_hash) values
  ('d0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T1', 'Counter', 'counter', encode(extensions.digest('secret-one', 'sha256'), 'hex')),
  ('d0000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T2', 'Counter 2', 'counter', encode(extensions.digest('secret-two', 'sha256'), 'hex'));

create function pg_temp.open(p_id text, p_device text, p_count jsonb) returns jsonb language sql as $$
  select jsonb_build_object('kind', 'open', 'shift', jsonb_build_object(
    'id', p_id, 'deviceId', p_device, 'businessDate', '2026-12-07', 'openedAt', '2026-12-07T03:00:00Z',
    'openedBy', 'a2000000-0000-0000-0000-0000000000a1', 'openedByName', 'Cashier A1',
    'openingCashPaise', 100000, 'openingCount', p_count));
$$;
create function pg_temp.cash(p_id text, p_kind text, p_purpose text, p_amount bigint, p_category text default null)
returns jsonb language sql as $$
  select jsonb_build_object('kind', 'cash', 'movement', jsonb_build_object(
    'id', p_id, 'shiftId', '5b000000-0000-7000-8000-000000000001', 'kind', p_kind, 'purpose', p_purpose,
    'category', p_category, 'amountPaise', p_amount, 'reason', 'Milk from Sanchi',
    'by', 'a2000000-0000-0000-0000-0000000000a1', 'byName', 'Cashier A1', 'at', '2026-12-07T05:00:00Z'));
$$;
grant execute on function pg_temp.open, pg_temp.cash to anon, authenticated;

-- Opening, counted note by note --------------------------------------------------------------
set local role anon;
select is(public.record_shift(pg_temp.open('5b000000-0000-7000-8000-000000000001', 'd0000000-0000-0000-0000-000000000001',
  '{"500": 1, "100": 4, "10": 10}'), 'secret-one') ->> 'status', 'saved', 'a day opens with its note count');
select throws_ok($$select public.record_shift(pg_temp.open('5b000000-0000-7000-8000-000000000002', 'd0000000-0000-0000-0000-000000000002',
  '{"2000": 1}'), 'secret-two')$$, '22023', null, 'notes that aren''t Indian currency today are refused');
select throws_ok($$select public.record_shift(pg_temp.open('5b000000-0000-7000-8000-000000000002', 'd0000000-0000-0000-0000-000000000002',
  '{"100": 1.5}'), 'secret-two')$$, '22023', null, 'half a note is refused');

-- Cash movements say what they were ------------------------------------------------------------
select is(public.record_shift(pg_temp.cash('5b000000-0000-7000-8000-0000000000c1', 'in', 'top_up', 50000), 'secret-one') ->> 'status',
  'saved', 'a top-up of change');
select is(public.record_shift(pg_temp.cash('5b000000-0000-7000-8000-0000000000c2', 'out', 'withdrawal', 200000), 'secret-one') ->> 'status',
  'saved', 'the owner taking cash');
select is(public.record_shift(pg_temp.cash('5b000000-0000-7000-8000-0000000000c3', 'out', 'expense', 12000, 'Milk'), 'secret-one') ->> 'status',
  'saved', 'an expense paid from the drawer');
select is(public.record_shift(pg_temp.cash('5b000000-0000-7000-8000-0000000000c3', 'out', 'expense', 12000, 'Milk'), 'secret-one') ->> 'status',
  'saved', 'sending it again is harmless');
select throws_ok($$select public.record_shift(pg_temp.cash('5b000000-0000-7000-8000-0000000000c4', 'in', 'withdrawal', 100), 'secret-one')$$,
  '23514', null, 'a withdrawal can''t put cash in');
select throws_ok($$select public.record_shift(pg_temp.cash('5b000000-0000-7000-8000-0000000000c5', 'out', 'expense', 100), 'secret-one')$$,
  '23514', null, 'an expense needs its category');
reset role;
select is((select category || ' ' || amount_paise || ' ' || paid_via || ' ' || (shift_id is not null)::text
           from public.expenses where id = '5b000000-0000-7000-8000-0000000000c3'),
  'Milk 12000 cash true', 'the drawer expense is also in Expenses, once');

-- Closing: cash by notes, UPI and card as received ---------------------------------------------
set local role anon;
select public.record_shift(jsonb_build_object('kind', 'close', 'close', jsonb_build_object(
  'shiftId', '5b000000-0000-7000-8000-000000000001', 'closedAt', '2026-12-07T16:00:00Z',
  'closedBy', 'a2000000-0000-0000-0000-0000000000a1', 'closedByName', 'Cashier A1',
  'countedCashPaise', 0, 'expectedCashPaise', 0, 'closingCount', '{"500": 0}'::jsonb,
  'countedUpiPaise', 5000, 'countedCardPaise', 0, 'note', null)), 'secret-one');
reset role;
select is((select array[top_up_paise, withdrawal_paise, drawer_expense_paise, counted_upi_paise, expected_upi_paise]
           from public.shift_summaries where id = '5b000000-0000-7000-8000-000000000001'),
  array[50000, 200000, 12000, 5000, 0]::bigint[], 'the log book shows top-ups, withdrawals, drawer expenses and UPI counted');
select is((select (opening_count ->> '500')::int + (closing_count ->> '500')::int
           from public.shifts where id = '5b000000-0000-7000-8000-000000000001'),
  1, 'both note counts are kept');

-- A locked subscription never stops the drawer or a bill ----------------------------------------
insert into public.subscription_periods (org_id, starts_on, ends_on, amount_paise)
values ('a1000000-0000-0000-0000-000000000000', (now() at time zone 'Asia/Kolkata')::date - 60,
        (now() at time zone 'Asia/Kolkata')::date - 30, 99900);
set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-0000-0000-0000000000a1", "role": "authenticated"}';
select is(public.record_shift(pg_temp.open('5b000000-0000-7000-8000-000000000003', 'd0000000-0000-0000-0000-000000000002', null), 'secret-two') ->> 'status',
  'saved', 'locked: a cashier signed in still opens the day');
select is(public.record_shift(jsonb_build_object('kind', 'cash', 'movement', jsonb_build_object(
    'id', '5b000000-0000-7000-8000-0000000000c6', 'shiftId', '5b000000-0000-7000-8000-000000000003', 'kind', 'out',
    'purpose', 'expense', 'category', 'Milk', 'amountPaise', 5000, 'reason', 'Milk',
    'by', 'a2000000-0000-0000-0000-0000000000a1', 'byName', 'Cashier A1', 'at', '2026-12-07T05:00:00Z')), 'secret-two') ->> 'status',
  'saved', 'and pays an expense from the drawer');
select is(public.upsert_order(jsonb_build_object(
    'id', '5b000000-0000-7000-8000-0000000000b1', 'deviceId', 'd0000000-0000-0000-0000-000000000002',
    'outletId', 'a1000000-0000-0000-0000-0000000000a1', 'financialYear', '2627', 'billSeq', 1,
    'billNumber', 'AONE-T2/2627/000001', 'businessDate', '2026-12-07', 'createdAt', '2026-12-07T07:00:00Z',
    'orderType', 'counter', 'customerPhone', '9826012345', 'customerName', 'Ravi Verma',
    'billedBy', jsonb_build_object('membershipId', 'a2000000-0000-0000-0000-0000000000a1', 'name', 'Cashier A1'),
    'tax', jsonb_build_object('gstScheme', 'regular', 'pricesIncludeTax', true, 'rounding', 'bill'),
    'totals', jsonb_build_object('itemTotalPaise', 14900, 'taxablePaise', 14190, 'cgstPaise', 355,
                                 'sgstPaise', 355, 'roundOffPaise', 0, 'totalPaise', 14900),
    'lines', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'itemId', null, 'name', 'Cold Coffee',
      'variantName', null, 'modifiers', '[]'::jsonb, 'unitPaise', 14900, 'qty', 1, 'taxRateBp', 500, 'lineTotalPaise', 14900)),
    'payments', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'mode', 'cash', 'amountPaise', 14900, 'tenderedPaise', null))),
  'secret-two') ->> 'status', 'saved', 'and a bill with a customer''s name still syncs');

select * from finish();
rollback;
