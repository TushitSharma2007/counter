-- Free rewards on bills: a code taken at the counter can be given back while the bill is open,
-- the bill links the reward when it syncs, and the owner sees it in the rewards list, reports
-- and the daily summary.
begin;
select plan(13);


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

insert into public.loyalty_programs (org_id, rules) values
  ('a1000000-0000-0000-0000-000000000000', '{"type": "stamps", "tiers": [{"at": 9, "reward": {"kind": "free_item", "name": "Cold Coffee", "itemId": "e0000000-0000-0000-0000-0000000000e1"}}]}');
insert into auth.users (id, email) values ('c1000000-0000-0000-0000-0000000000c1', null);
insert into public.loyalty_customers (id, name, phone) values ('c1000000-0000-0000-0000-0000000000c1', 'Riya', '9876500001');
insert into public.loyalty_cards (id, org_id, outlet_id, customer_id, phone) values
  ('ca000000-0000-0000-0000-0000000000c1', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'c1000000-0000-0000-0000-0000000000c1', '9876500001');
insert into public.loyalty_rewards (id, org_id, card_id, customer_id, tier_index, title, reward, code, expires_at) values
  ('1e000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'ca000000-0000-0000-0000-0000000000c1',
   'c1000000-0000-0000-0000-0000000000c1', 0, 'Free Cold Coffee',
   '{"kind": "free_item", "name": "Cold Coffee", "itemId": "e0000000-0000-0000-0000-0000000000e1"}', 'RWD234', now() + interval '30 days');

-- The cashier at A One takes the code: what to put on the bill comes back.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select is((public.loyalty_redeem('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'rwd234')) -> 'reward' ->> 'itemId',
  'e0000000-0000-0000-0000-0000000000e1', 'the code gives the menu item to put on the bill');
-- The free line comes off before paying: the code works again.
select lives_ok($$select public.loyalty_unredeem('1e000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-0000000000a1')$$,
  'the cashier gives it back');
select is((select status from public.loyalty_rewards where id = '1e000000-0000-0000-0000-000000000001'), 'available',
  'it is the customer''s again');
select is((public.loyalty_redeem('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'RWD234')) ->> 'id',
  '1e000000-0000-0000-0000-000000000001', 'and can be taken again');
reset role;

-- The bill: a paid Cold Coffee plus the free one at ₹0, linked to the reward.
set local role anon;
select public.upsert_order(
  jsonb_set(pg_temp.bill('01900000-0000-7000-8000-000000000011', 'd0000000-0000-0000-0000-000000000001', 'T1', 11), '{lines}',
    pg_temp.bill('01900000-0000-7000-8000-000000000011', 'd0000000-0000-0000-0000-000000000001', 'T1', 11) -> 'lines'
    || jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'itemId', null, 'name', 'Cold Coffee', 'variantName', null,
         'modifiers', '[]'::jsonb, 'unitPaise', 0, 'qty', 1, 'taxRateBp', 500, 'lineTotalPaise', 0,
         'note', 'Loyalty reward', 'rewardId', '1e000000-0000-0000-0000-000000000001'))),
  'secret-one');
reset role;
select is((select order_id from public.loyalty_rewards where id = '1e000000-0000-0000-0000-000000000001'),
  '01900000-0000-7000-8000-000000000011'::uuid, 'the reward points at its bill');
select is((select count(*) from public.order_items where loyalty_reward_id is not null and order_id = '01900000-0000-7000-8000-000000000011'),
  1::bigint, 'the free line keeps its reward');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select lives_ok($$select public.loyalty_unredeem('1e000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-0000000000a1')$$,
  'giving back a reward already on a paid bill does nothing');
select throws_ok($$select public.loyalty_reward_log('a1000000-0000-0000-0000-000000000000', current_date - 1, current_date + 1)$$,
  '42501', null, 'cashiers don''t see the rewards list');

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select is((select status from public.loyalty_rewards where id = '1e000000-0000-0000-0000-000000000001'), 'redeemed',
  'it stays given');
select is((public.loyalty_reward_log('a1000000-0000-0000-0000-000000000000', current_date - 1, current_date + 1)) -> 'rows' -> 0 ->> 'billNumber',
  'AONE-T1/2627/000011', 'the owner sees the reward with its bill');
select is(jsonb_array_length((public.report_extras('a1000000-0000-0000-0000-000000000000', '2026-11-10', '2026-11-10')) -> 'rewards'),
  1, 'reports list the free reward');
select is((public.daily_summary('a1000000-0000-0000-0000-000000000000', '2026-11-10')) ->> 'rewards', '1',
  'the daily summary counts it');
reset role;

-- A free reward on its own: a ₹0 bill with no payment.
set local role anon;
select lives_ok($$select public.upsert_order(
  jsonb_set(jsonb_set(jsonb_set(pg_temp.bill('01900000-0000-7000-8000-000000000012', 'd0000000-0000-0000-0000-000000000001', 'T1', 12, 0, 0),
    '{payments}', '[]'), '{totals}', '{"itemTotalPaise": 0, "taxablePaise": 0, "cgstPaise": 0, "sgstPaise": 0, "roundOffPaise": 0, "totalPaise": 0, "discountPaise": 0}'),
    '{lines}', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'itemId', null, 'name', 'Cold Coffee', 'variantName', null,
         'modifiers', '[]'::jsonb, 'unitPaise', 0, 'qty', 1, 'taxRateBp', 500, 'lineTotalPaise', 0))),
  'secret-one')$$, 'a free reward on its own is a ₹0 bill with no payment');
reset role;

select * from finish();
rollback;
