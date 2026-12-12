-- Zomato and Swiggy orders: what they keep is fixed when the order is billed, they count in sales
-- but in no drawer, payouts are checked against what was due, and nobody else sees any of it.
begin;
select plan(34);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a1', 'cashier-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a8', 'manager-a1@test.local'),
  ('a0000000-0000-0000-0000-0000000000a9', 'manager-a2@test.local'),
  ('b0000000-0000-0000-0000-00000000000b', 'owner-b@test.local');
insert into public.profiles (id, full_name) select id, email from auth.users where email like '%@test.local';
insert into public.orgs (id, name, slug) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a'),
  ('b1000000-0000-0000-0000-000000000000', 'Org B', 'org-b');
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE'),
  ('a1000000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000000', 'A Two', 'ATWO');
insert into public.memberships (id, org_id, user_id, role, outlet_ids) values
  ('a2000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('a2000000-0000-0000-0000-0000000000a8', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a8', 'manager', '{a1000000-0000-0000-0000-0000000000a1}'),
  ('a2000000-0000-0000-0000-0000000000a9', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a9', 'manager', '{a1000000-0000-0000-0000-0000000000a2}'),
  ('a2000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a1', 'cashier', '{a1000000-0000-0000-0000-0000000000a1}'),
  ('b2000000-0000-0000-0000-00000000000b', 'b1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-00000000000b', 'owner', '{}');
insert into public.devices (id, org_id, outlet_id, code, label, kind, secret_hash) values
  ('d0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T1', 'Counter', 'counter', encode(extensions.digest('secret-one', 'sha256'), 'hex'));

-- An order as @repo/pos-core builds it: ₹179 listed, some of it off as the platform's offer.
create function pg_temp.bill(p_seq int, p_channel text, p_off bigint default 0, p_mode text default 'online')
returns jsonb language sql as $$
  select jsonb_build_object(
    'id', '01900000-0000-7000-8000-00000000000' || p_seq, 'deviceId', 'd0000000-0000-0000-0000-000000000001',
    'outletId', 'a1000000-0000-0000-0000-0000000000a1', 'financialYear', '2627', 'billSeq', p_seq,
    'billNumber', 'AONE-T1/2627/00000' || p_seq,
    'businessDate', current_date, 'createdAt', now(), 'orderType', 'delivery', 'customerPhone', null,
    'channel', p_channel, 'channelOrderId', case when p_channel is not null then ' 48' || p_seq || ' ' end,
    'billedBy', jsonb_build_object('membershipId', 'a2000000-0000-0000-0000-0000000000a1', 'name', 'Cashier A1'),
    'tax', jsonb_build_object('gstScheme', case when p_channel is null then 'regular' else 'platform' end, 'pricesIncludeTax', true, 'rounding', 'bill'),
    'totals', jsonb_build_object('itemTotalPaise', 17900, 'discountPaise', p_off, 'taxablePaise', 17900 - p_off, 'cgstPaise', 0,
                                 'sgstPaise', 0, 'roundOffPaise', 0, 'totalPaise', 17900 - p_off),
    'lines', jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid(), 'itemId', null, 'name', 'Cold Coffee', 'variantName', null, 'modifiers', '[]'::jsonb,
      'unitPaise', 17900, 'qty', 1, 'taxRateBp', 500, 'lineTotalPaise', 17900)),
    'payments', jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid(), 'mode', p_mode, 'amountPaise', 17900 - p_off, 'tenderedPaise', null))
  );
$$;
grant execute on function pg_temp.bill to anon, authenticated;

-- What they keep: the owner sets it, staff at the outlet read it.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select lives_ok($$insert into public.outlet_platforms (org_id, outlet_id, platform, keep_bp, markup_bp) values
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'zomato', 2000, 2000),
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'swiggy', null, 0)$$, 'the owner sets up both');
select throws_ok($$update public.outlet_platforms set keep_bp = 9000$$, '23514', null, 'nobody keeps 90%');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select is((select count(*) from public.outlet_platforms), 2::bigint, 'a cashier reads the prices to bill with');
update public.outlet_platforms set markup_bp = 0;
select is((select sum(markup_bp) from public.outlet_platforms), 2000::bigint, 'but can''t change them');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a8"}', true);
select throws_ok($$insert into public.outlet_platforms (org_id, outlet_id, platform) values ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'zomato')$$, '42501', null, 'nor can a manager');

-- Bills from the counter.
set local role anon;
select set_config('request.jwt.claims', '', true);
select is(public.upsert_order(pg_temp.bill(1, 'zomato'), 'secret-one') ->> 'status', 'saved', 'a Zomato order is billed');
select is(public.upsert_order(pg_temp.bill(2, 'zomato', 7900), 'secret-one') ->> 'status', 'saved', 'one with an offer on it');
select is(public.upsert_order(pg_temp.bill(3, 'swiggy'), 'secret-one') ->> 'status', 'saved', 'a Swiggy order, their rate not set yet');
select is(public.upsert_order(pg_temp.bill(4, null, 0, 'cash'), 'secret-one') ->> 'status', 'saved', 'and an ordinary one');
select throws_ok($$select public.change_payments('{"orderId":"01900000-0000-7000-8000-000000000001","deviceId":"d0000000-0000-0000-0000-000000000001","reason":"Paid cash","approvedBy":"a2000000-0000-0000-0000-0000000000a8","payments":[{"id":"01900000-0000-7000-8000-0000000000ff","mode":"cash","amountPaise":17900}]}', 'secret-one')$$, '22023', null, 'a platform order can''t be turned into cash');
select lives_ok($$select public.save_running_order('{"deviceId":"d0000000-0000-0000-0000-000000000001","order":{"id":"01900000-0000-7000-8000-000000000009","outletId":"a1000000-0000-0000-0000-0000000000a1","deviceId":"d0000000-0000-0000-0000-000000000001","orderType":"delivery","status":"open","rev":1,"openedAt":"2026-12-11T06:00:00Z","openedBy":{"membershipId":null,"name":"C"},"channel":"swiggy","channelOrderId":"771"},"kots":[]}', 'secret-one')$$, 'a running one is saved');
select is((select o ->> 'channel' || ' ' || (o ->> 'channelOrderId') from jsonb_array_elements(public.outlet_live('a1000000-0000-0000-0000-0000000000a1', 'd0000000-0000-0000-0000-000000000001', 'secret-one')) o), 'swiggy 771', 'and the kitchen sees where it is from');
reset role;

select is((select channel_order_id || '/' || channel_fee_bp from public.orders where org_id = 'a1000000-0000-0000-0000-000000000000' and bill_seq = 1 and channel = 'zomato'), '481/2000', 'the ID and the rate are kept on the bill');
select is((select count(*) from public.audit_log where action = 'order.discount' and org_id = 'a1000000-0000-0000-0000-000000000000'), 0::bigint, 'a platform''s offer isn''t logged as a cashier''s discount');

-- A new rate changes nothing already billed; a first rate fills in what had none.
update public.outlet_platforms set keep_bp = 2500;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
create temp table r as select public.platform_report('a1000000-0000-0000-0000-000000000000', current_date, current_date) as r;
grant select on r to authenticated;
select is((select r -> 'platforms' -> 0 from r), '{"platform":"zomato","orders":2,"salesPaise":27900,"discountPaise":7900,"feePaise":5580,"noRate":0}'::jsonb, 'Zomato: 20% of what was sold then');
select is((select r -> 'platforms' -> 1 ->> 'feePaise' from r), '4475', 'Swiggy: the rate set later');
select is((select (r -> 'waiting' -> 0 ->> 'orders') || ' ' || (r -> 'waiting' -> 0 ->> 'expectedPaise') from r), '2 22320', 'all of it still to come');

-- What they paid.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a8"}', true);
select lives_ok($$insert into public.platform_payouts (org_id, outlet_id, platform, from_date, to_date, received_paise, reference) values ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'zomato', current_date - 6, current_date, 22000, 'UTR1')$$, 'the outlet''s manager adds a payout');
select throws_ok($$insert into public.platform_payouts (org_id, outlet_id, platform, from_date, to_date, received_paise) values ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'zomato', current_date, current_date + 6, 1)$$, '23P01', null, 'the same day can''t be paid twice');
select lives_ok($$insert into public.platform_payouts (org_id, outlet_id, platform, from_date, to_date, received_paise) values ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'swiggy', current_date - 9, current_date - 3, 100)$$, 'the other platform has its own days');
select throws_ok($$insert into public.platform_payouts (org_id, outlet_id, platform, from_date, to_date, received_paise) values ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a2', 'zomato', current_date, current_date, 1)$$, '42501', null, 'not for an outlet they don''t run');
create temp table r2 as select public.platform_report('a1000000-0000-0000-0000-000000000000', current_date, current_date) as r;
select is((select (r -> 'payouts' -> 0 ->> 'orders') || ' ' || (r -> 'payouts' -> 0 ->> 'expectedPaise') || ' ' || (r -> 'payouts' -> 0 ->> 'receivedPaise') from r2), '2 22320 22000', 'the payout against what was due: ₹3.20 short');
select is((select jsonb_path_query_array(r, '$.waiting[*].platform') from r2), '["swiggy"]'::jsonb, 'only Swiggy''s order is still to come');

-- The rest of the books.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select is((public.sales_summary('a1000000-0000-0000-0000-000000000000', current_date) -> 'payments')::text, '{"upi": 0, "card": 0, "cash": 17900, "online": 45800}', 'the dashboard keeps them apart from cash');
select is(public.sales_report('a1000000-0000-0000-0000-000000000000', current_date, current_date) -> 'summary' ->> 'platformSalesPaise', '45800', 'GST the platforms pay is counted apart');
select is(public.sales_report('a1000000-0000-0000-0000-000000000000', current_date, current_date) -> 'gst' -> 0 ->> 'taxablePaise', '17048', 'and only the counter''s own bill is in the GST table');
select is(public.sales_report('a1000000-0000-0000-0000-000000000000', current_date, current_date) -> 'days' -> 0 ->> 'onlinePaise', '45800', 'and it has its column by day');
select is(public.report_extras('a1000000-0000-0000-0000-000000000000', current_date, current_date) -> 'payments' ->> 'online', '45800', 'and in the executive report');
select is(public.daily_summary('a1000000-0000-0000-0000-000000000000', current_date) -> 'payments' ->> 'online', '45800', 'and the daily summary');
select is((public.profit_and_loss('a1000000-0000-0000-0000-000000000000', current_date, current_date) ->> 'platformFeesPaise')::bigint, 10055::bigint, 'what they keep comes off the profit');
select is((public.profit_and_loss('a1000000-0000-0000-0000-000000000000', current_date, current_date) ->> 'netProfitPaise')::bigint, (63700 - 10055)::bigint, 'and only once');

-- Nobody else.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select is((select count(*) from public.platform_payouts), 0::bigint, 'a cashier doesn''t see payouts');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a9"}', true);
select is((select count(*) from public.platform_payouts), 0::bigint, 'nor another outlet''s manager');
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select is((select count(*) from public.platform_payouts) + (select count(*) from public.outlet_platforms)
  + jsonb_array_length(public.platform_report('a1000000-0000-0000-0000-000000000000', current_date - 30, current_date) -> 'platforms'), 0::bigint, 'nor another business');

select * from finish();
rollback;
