-- Imprint: taps are single-use and tag-bound, bill match finds the customer's bill, one phone per
-- card per cafe, rewards redeem once at the counter, and customers see only their own card.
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

-- Org A's loyalty: an NFC stamp at A One. Two customers.
insert into public.loyalty_programs (org_id, rules) values
  ('a1000000-0000-0000-0000-000000000000', '{"type": "stamps", "tiers": [{"at": 9, "reward": {"kind": "free_item", "name": "Cold Coffee"}}]}');
insert into public.loyalty_stamp_points (id, org_id, outlet_id, kind, label, token) values
  ('f0000000-0000-0000-0000-0000000000f1', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'nfc_basic', 'Counter', 'tok-a1');
insert into auth.users (id, email) values
  ('c1000000-0000-0000-0000-0000000000c1', null), ('c1000000-0000-0000-0000-0000000000c2', null);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c1000000-0000-0000-0000-0000000000c1"}', true);
select lives_ok($$select public.loyalty_save_profile('Riya', '9876500001')$$, 'a customer saves name and phone');
select set_config('request.jwt.claims', '{"sub":"c1000000-0000-0000-0000-0000000000c2"}', true);
select lives_ok($$select public.loyalty_save_profile('Not Riya', '9876500001')$$, 'another customer types the same number');
reset role;

-- A bill at A One with Riya's number, just now.
set local role anon;
select public.upsert_order(jsonb_set(pg_temp.bill('01900000-0000-7000-8000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'T1', 1),
  '{customerPhone}', '"9876500001"') || jsonb_build_object('createdAt', now()), 'secret-one');
reset role;

create temp table t (k text, v jsonb);
grant all on t to service_role, authenticated;

set local role service_role;
insert into t select 'tap1', public.loyalty_open_intent('{"token": "tok-a1", "uid": "04A1B2C3D4E5F6", "counter": 5}');
select is((select v ->> 'error' from t where k = 'tap1'), null, 'a tap opens an intent');
select is((public.loyalty_open_intent('{"token": "tok-a1", "uid": "04A1B2C3D4E5F6", "counter": 5}')) ->> 'error',
  'already_used', 'the same counter is refused');
select is((public.loyalty_open_intent('{"token": "tok-a1", "uid": "04FFFFFFFFFFFF", "counter": 9}')) ->> 'error',
  'wrong_tag', 'a different tag is refused');

insert into t select 'claim', public.loyalty_begin_claim(jsonb_build_object(
  'intentId', (select v ->> 'intentId' from t where k = 'tap1'), 'customerId', 'c1000000-0000-0000-0000-0000000000c1'));
select is((select v ->> 'matchedOrderId' from t where k = 'claim'), '01900000-0000-7000-8000-000000000001',
  'the bill with her number is found for bill match');
select is((public.loyalty_begin_claim(jsonb_build_object(
  'intentId', (select v ->> 'intentId' from t where k = 'tap1'), 'customerId', 'c1000000-0000-0000-0000-0000000000c2'))) ->> 'error',
  'already_used', 'someone else cannot claim the same tap');

-- With no fresh bill to prove it, a number that has a card here can't be used by another sign-in.
reset role;
update public.orders set created_at = now() - interval '10 minutes' where id = '01900000-0000-7000-8000-000000000001';
set local role service_role;
insert into t select 'tap2', public.loyalty_open_intent('{"token": "tok-a1", "uid": "04A1B2C3D4E5F6", "counter": 6}');
select is((public.loyalty_begin_claim(jsonb_build_object(
  'intentId', (select v ->> 'intentId' from t where k = 'tap2'), 'customerId', 'c1000000-0000-0000-0000-0000000000c2'))) ->> 'error',
  'phone_taken', 'one phone number, one card per cafe');
reset role;
update public.orders set created_at = now() where id = '01900000-0000-7000-8000-000000000001';
set local role service_role;

select is((public.loyalty_apply(jsonb_build_object(
  'stampId', (select v -> 'stamp' ->> 'id' from t where k = 'claim'), 'version', 0, 'status', 'approved', 'count', 1,
  'posOrderId', '01900000-0000-7000-8000-000000000001',
  'next', jsonb_build_object('stamps', 0, 'points', 0, 'lifetimeStamps', 9, 'welcomeGiven', false),
  'rewards', jsonb_build_array(jsonb_build_object('tierIndex', 0, 'title', 'Free Cold Coffee',
    'reward', jsonb_build_object('kind', 'free_item', 'name', 'Cold Coffee'), 'expiresAt', now() + interval '30 days'))))) ->> 'status',
  'approved', 'the stamp is applied with its reward');
select is((public.loyalty_apply(jsonb_build_object(
  'stampId', (select v -> 'stamp' ->> 'id' from t where k = 'claim'), 'version', 0, 'status', 'approved', 'count', 1,
  'next', '{}'::jsonb))) ->> 'repeat', 'true', 'deciding the same stamp again changes nothing');
insert into t select 'code', to_jsonb((select code from public.loyalty_rewards where org_id = 'a1000000-0000-0000-0000-000000000000' limit 1));
reset role;

-- Riya sees her own card and reward; the other customer sees nothing of hers.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c1000000-0000-0000-0000-0000000000c1"}', true);
select is((select count(*) from public.loyalty_rewards), 1::bigint, 'a customer sees her reward');
select set_config('request.jwt.claims', '{"sub":"c1000000-0000-0000-0000-0000000000c2"}', true);
select is((select count(*) from public.loyalty_cards) + (select count(*) from public.loyalty_rewards), 0::bigint,
  'another customer sees none of it');
select throws_ok($$select public.loyalty_redeem('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'ABCDEF')$$,
  '42501', null, 'customers cannot redeem at the counter');

-- The cashier at A One redeems it once.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select is((public.loyalty_redeem('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
  lower((select v #>> '{}' from t where k = 'code')))) ->> 'title', 'Free Cold Coffee', 'the cashier confirms the code');
select throws_ok(format($$select public.loyalty_redeem('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', %L)$$,
  (select v #>> '{}' from t where k = 'code')), '22023', null, 'a code works once');
select throws_ok($$select public.loyalty_add_stamp_point('a1000000-0000-0000-0000-0000000000a1', 'qr_static', 'QR')$$,
  '42501', null, 'cashiers cannot add stamps');
reset role;

select * from finish();
rollback;
