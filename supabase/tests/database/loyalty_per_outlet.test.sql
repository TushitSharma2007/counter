-- Imprint per outlet: each outlet runs its own card and sets its stamps, a stamp needs a bill from the
-- last 5 minutes, and a first-time customer confirms the number the cashier typed.
begin;
select plan(21);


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

-- Org A's loyalty: a stamp at A One only. Riya has no card yet; Kabir has one at A One.
insert into public.loyalty_programs (org_id, rules) values
  ('a1000000-0000-0000-0000-000000000000', '{"type": "stamps", "tiers": [{"at": 9, "reward": {"kind": "free_item", "name": "Cold Coffee"}}]}');
insert into public.loyalty_stamp_points (id, org_id, outlet_id, kind, label, token) values
  ('f0000000-0000-0000-0000-0000000000f1', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'nfc_basic', 'Counter', 'tok-a1'),
  ('f0000000-0000-0000-0000-0000000000f2', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a2', 'qr_static', 'QR', 'tok-a2');
insert into auth.users (id, email) values
  ('c1000000-0000-0000-0000-0000000000c1', null), ('c1000000-0000-0000-0000-0000000000c2', null),
  ('c1000000-0000-0000-0000-0000000000c3', null);
insert into public.loyalty_customers (id, name, phone) values ('c1000000-0000-0000-0000-0000000000c2', 'Kabir', '9876500002');
insert into public.loyalty_cards (org_id, outlet_id, customer_id, phone) values
  ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', 'c1000000-0000-0000-0000-0000000000c2', '9876500002');

select is((select bill_match_minutes from public.loyalty_programs where org_id = 'a1000000-0000-0000-0000-000000000000'), 5::smallint, 'a bill counts for 5 minutes by default');

-- Bills at A One: Riya 10 minutes ago (too old), Kabir 2 minutes ago (has a card), Riya Sharma a minute ago.
set local role anon;
select public.upsert_order(jsonb_set(pg_temp.bill('01900000-0000-7000-8000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'T1', 1),
  '{customerPhone}', '"9876500003"') || jsonb_build_object('createdAt', now() - interval '10 minutes'), 'secret-one');
select public.upsert_order(jsonb_set(pg_temp.bill('01900000-0000-7000-8000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'T1', 2),
  '{customerPhone}', '"9876500001"') || jsonb_build_object('createdAt', now() - interval '1 minute', 'customerName', 'Riya Sharma'), 'secret-one');
select public.upsert_order(jsonb_set(pg_temp.bill('01900000-0000-7000-8000-000000000003', 'd0000000-0000-0000-0000-000000000001', 'T1', 3),
  '{customerPhone}', '"9876500002"') || jsonb_build_object('createdAt', now() - interval '2 minutes'), 'secret-one');
reset role;

create temp table t (k text, v jsonb);
grant all on t to service_role, authenticated;

set local role service_role;
insert into t select 'tap1', public.loyalty_open_intent('{"token": "tok-a1", "uid": "04A1B2C3D4E5F6", "counter": 5}');
insert into t select 'hint', public.loyalty_suggest(jsonb_build_object('intentId', (select v ->> 'intentId' from t where k = 'tap1')));
select is((select v from t where k = 'hint'), '{"hint": "98•••••001", "name": "Riya"}'::jsonb,
  'the newest bill with no card yet is offered, masked, with a first name only');
select is((public.loyalty_take_suggestion(jsonb_build_object('intentId', (select v ->> 'intentId' from t where k = 'tap1'),
  'customerId', 'c1000000-0000-0000-0000-0000000000c1', 'hint', '98•••••999'))) ->> 'error',
  'changed', 'a hint that no longer matches is refused');
select is((public.loyalty_take_suggestion(jsonb_build_object('intentId', (select v ->> 'intentId' from t where k = 'tap1'),
  'customerId', 'c1000000-0000-0000-0000-0000000000c1', 'hint', '98•••••001'))) ->> 'ok',
  'true', 'yes, that is me');
select is((select name || ' ' || phone from public.loyalty_customers where id = 'c1000000-0000-0000-0000-0000000000c1'),
  'Riya Sharma 9876500001', 'her profile comes from the bill');
select is((public.loyalty_take_suggestion(jsonb_build_object('intentId', (select v ->> 'intentId' from t where k = 'tap1'),
  'customerId', 'c1000000-0000-0000-0000-0000000000c1', 'hint', '98•••••001'))) ->> 'error',
  'has_profile', 'it works once');
insert into t select 'claim', public.loyalty_begin_claim(jsonb_build_object(
  'intentId', (select v ->> 'intentId' from t where k = 'tap1'), 'customerId', 'c1000000-0000-0000-0000-0000000000c1'));
select is((select v ->> 'matchedOrderId' from t where k = 'claim'), '01900000-0000-7000-8000-000000000002',
  'her bill from a minute ago matches');

-- Once Kabir's bill is 6 minutes old it no longer matches.
update public.orders set created_at = now() - interval '6 minutes' where id = '01900000-0000-7000-8000-000000000003';
insert into t select 'tap2', public.loyalty_open_intent('{"token": "tok-a1", "uid": "04A1B2C3D4E5F6", "counter": 6}');
select is((public.loyalty_begin_claim(jsonb_build_object(
  'intentId', (select v ->> 'intentId' from t where k = 'tap2'), 'customerId', 'c1000000-0000-0000-0000-0000000000c2'))) ->> 'matchedOrderId',
  null, 'a bill older than 5 minutes does not count');

-- Each outlet runs its own card: Kabir at A Two gets a second card.
insert into t select 'tap3', public.loyalty_open_intent('{"token": "tok-a2"}');
select is((public.loyalty_begin_claim(jsonb_build_object(
  'intentId', (select v ->> 'intentId' from t where k = 'tap3'), 'customerId', 'c1000000-0000-0000-0000-0000000000c2'))) -> 'card' ->> 'stamps',
  '0', 'a new card at another outlet');
select is((select count(*) from public.loyalty_cards where customer_id = 'c1000000-0000-0000-0000-0000000000c2'), 2::bigint,
  'one card per outlet');
select is((public.loyalty_suggest(jsonb_build_object('intentId',
  (public.loyalty_open_intent('{"token": "tok-a2"}')) ->> 'intentId'))) ->> 'none', 'true',
  'nothing to offer at an outlet with no recent bill');
reset role;

-- The manager at A Two sets 6 stamps there; not at A One. Cashiers cannot.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a9"}', true);
select lives_ok($$select public.loyalty_set_outlet_stamps('a1000000-0000-0000-0000-0000000000a2', 6)$$, 'a manager sets stamps at their outlet');
select throws_ok($$select public.loyalty_set_outlet_stamps('a1000000-0000-0000-0000-0000000000a1', 6)$$, '42501', null, 'but not at another');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select throws_ok($$select public.loyalty_set_outlet_stamps('a1000000-0000-0000-0000-0000000000a1', 6)$$, '42501', null, 'cashiers cannot');

-- The paid screen at A One: the card's 9 stamps, and Riya not stamped yet.
select is(public.loyalty_order_stamp('01900000-0000-7000-8000-000000000002', 'a1000000-0000-0000-0000-0000000000a1'),
  '{"needed": 9, "stamp": null}'::jsonb, 'the counter sees the stamp is still to be tapped');
reset role;

set local role service_role;
select is((public.loyalty_stamp_context((select v -> 'stamp' ->> 'id' from t where k = 'claim')::uuid)) ->> 'stampsNeeded', null,
  'A One uses the card''s number');
reset role;

-- (His earlier request at A One was turned down.)
update public.loyalty_stamps set status = 'rejected'
where customer_id = 'c1000000-0000-0000-0000-0000000000c2' and status = 'pending';
-- Kabir scans again from a browser that forgot him (an in-app scanner) and types his number:
-- a fresh bill with it joins his card instead of refusing the number.
set local role anon;
select public.upsert_order(jsonb_set(pg_temp.bill('01900000-0000-7000-8000-000000000004', 'd0000000-0000-0000-0000-000000000001', 'T1', 4),
  '{customerPhone}', '"9876500002"') || jsonb_build_object('createdAt', now()), 'secret-one');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c1000000-0000-0000-0000-0000000000c3"}', true);
select public.loyalty_save_profile('Kabir', '9876500002');
reset role;
set local role service_role;
insert into t select 'tap4', public.loyalty_open_intent('{"token": "tok-a1", "uid": "04A1B2C3D4E5F6", "counter": 8}');
insert into t select 'link', public.loyalty_begin_claim(jsonb_build_object(
  'intentId', (select v ->> 'intentId' from t where k = 'tap4'), 'customerId', 'c1000000-0000-0000-0000-0000000000c3'));
select is((select v ->> 'matchedOrderId' from t where k = 'link'), '01900000-0000-7000-8000-000000000004',
  'his new bill proves the number');
select is((select same_as from public.loyalty_customers where id = 'c1000000-0000-0000-0000-0000000000c3'),
  'c1000000-0000-0000-0000-0000000000c2'::uuid, 'the new sign-in joins Kabir');
select is((select customer_id from public.loyalty_stamps where id = (select v -> 'stamp' ->> 'id' from t where k = 'link')::uuid),
  'c1000000-0000-0000-0000-0000000000c2'::uuid, 'the stamp goes on his card, not a new one');
select is((select count(*) from public.loyalty_events where type = 'card.linked'), 1::bigint, 'the owner can see it was joined');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c1000000-0000-0000-0000-0000000000c3"}', true);
select is(jsonb_array_length(public.loyalty_card('org-a') -> 'cards'),
  2, 'that browser now shows his cards');
reset role;

select * from finish();
rollback;
