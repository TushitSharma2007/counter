-- Imprint: pairing a QR screen (code once, secret server-only, pairing again cuts off the old
-- device), scanning it (one stamp per customer per code), and the console's customer list and
-- activity (owners and managers, their outlets only, never another business).
begin;
select plan(22);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a8', 'manager-a1@test.local'),
  ('a0000000-0000-0000-0000-0000000000a1', 'cashier-a1@test.local'),
  ('b0000000-0000-0000-0000-00000000000b', 'owner-b@test.local');
insert into public.profiles (id, full_name) values
  ('a0000000-0000-0000-0000-00000000000a', 'Owner A'),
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
  ('a2000000-0000-0000-0000-0000000000a8', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a8', 'manager', '{a1000000-0000-0000-0000-0000000000a1}'),
  ('a2000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a1', 'cashier', '{a1000000-0000-0000-0000-0000000000a1}'),
  ('b2000000-0000-0000-0000-00000000000b', 'b1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-00000000000b', 'owner', '{}');
insert into public.loyalty_programs (org_id, rules, stamp_mode) values
  ('a1000000-0000-0000-0000-000000000000', '{"type": "stamps", "tiers": [{"at": 9, "reward": {"kind": "free_item", "name": "Cold Coffee"}}]}', 'staff_approval');
insert into auth.users (id, email) values
  ('c1000000-0000-0000-0000-0000000000c1', null), ('c1000000-0000-0000-0000-0000000000c2', null);
insert into public.loyalty_customers (id, name, phone) values
  ('c1000000-0000-0000-0000-0000000000c1', 'Riya', '9876500001'),
  ('c1000000-0000-0000-0000-0000000000c2', 'Kabir', '9876500002');

create temp table t (k text primary key, v jsonb);
grant all on t to authenticated, service_role;

-- The manager of A One adds a QR screen there and gets a code; a cashier can't.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a8"}', true);
insert into t values ('point', public.loyalty_add_stamp_point('a1000000-0000-0000-0000-0000000000a1', 'qr_rotating', 'Counter screen'));
select is((select v ->> 'kind' from t where k = 'point'), 'qr_rotating', 'a manager adds a QR screen at their outlet');
select is((select v ->> 'tagPassword' from t where k = 'point'), null, 'a QR screen has no tag password');
select throws_ok($$ select public.loyalty_add_stamp_point('a1000000-0000-0000-0000-0000000000a1', 'qr_static', 'Printed') $$,
  '22023', null, 'printed QR codes are not offered any more');
insert into t values ('code', public.loyalty_display_code((select (v ->> 'id')::uuid from t where k = 'point')));
select matches((select v ->> 'code' from t where k = 'code'), '^[A-Z2-9]{8}$', 'the pairing code is 8 characters');
select throws_ok($$ select * from public.loyalty_display_keys $$, '42501', null, 'staff never read display secrets');

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select throws_ok($$ select public.loyalty_display_code((select (v ->> 'id')::uuid from t where k = 'point')) $$,
  '42501', null, 'a cashier can''t make a pairing code');
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select throws_ok($$ select public.loyalty_display_code((select (v ->> 'id')::uuid from t where k = 'point')) $$,
  '42501', null, 'another business can''t pair it');
select throws_ok($$ select public.loyalty_pair_display(jsonb_build_object('code', (select v ->> 'code' from t where k = 'code'))) $$,
  '42501', null, 'only the server pairs a device');

-- The device types the code (through the function): it gets a secret, once.
set local role service_role;
insert into t values ('paired', public.loyalty_pair_display(jsonb_build_object('code', lower((select v ->> 'code' from t where k = 'code')))));
select matches((select v ->> 'secret' from t where k = 'paired'), '^[A-Za-z0-9_-]{43}$', 'pairing gives the device its secret');
select is((select v ->> 'outlet' from t where k = 'paired'), 'A One', 'and says which outlet it shows');
select is(public.loyalty_pair_display(jsonb_build_object('code', (select v ->> 'code' from t where k = 'code'))),
  '{"error": "bad_code"}'::jsonb, 'a code works once');
select is(public.loyalty_display_secret((select (v ->> 'id')::uuid from t where k = 'point')),
  (select v ->> 'secret' from t where k = 'paired'), 'the server checks codes against that secret');
select isnt((select display_paired_at from public.loyalty_stamp_points where id = (select (v ->> 'id')::uuid from t where k = 'point')),
  null, 'the console sees it is paired');

-- A scan at step 100: one stamp request per customer, however often they scan that code.
insert into t values ('scan1', public.loyalty_open_qr_intent(jsonb_build_object('pointId', (select v ->> 'id' from t where k = 'point'), 'step', 100, 'ip', '1.2.3.4', 'ua', 'phone')));
insert into t values ('scan2', public.loyalty_open_qr_intent(jsonb_build_object('pointId', (select v ->> 'id' from t where k = 'point'), 'step', 100, 'ip', '1.2.3.4', 'ua', 'phone')));
insert into t values ('claim1', public.loyalty_begin_claim(jsonb_build_object('intentId', (select v ->> 'intentId' from t where k = 'scan1'), 'customerId', 'c1000000-0000-0000-0000-0000000000c1')));
select is((select v -> 'stamp' ->> 'method' from t where k = 'claim1'), 'qr_rotating', 'a scanned code makes a stamp request');
select is(public.loyalty_begin_claim(jsonb_build_object('intentId', (select v ->> 'intentId' from t where k = 'scan2'), 'customerId', 'c1000000-0000-0000-0000-0000000000c1')),
  '{"error": "already_used"}'::jsonb, 'the same customer can''t use the same code twice');
select is((select v -> 'stamp' ->> 'method' from public.loyalty_begin_claim(jsonb_build_object('intentId', (select v ->> 'intentId' from t where k = 'scan2'), 'customerId', 'c1000000-0000-0000-0000-0000000000c2')) as v),
  'qr_rotating', 'someone else can scan the same code');

-- Pairing again cuts off the old device.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select public.loyalty_unpair_display((select (v ->> 'id')::uuid from t where k = 'point'));
set local role service_role;
select is(public.loyalty_display_secret((select (v ->> 'id')::uuid from t where k = 'point')), null,
  'unpairing stops its codes at once');

-- The console: customers and activity.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select is((public.loyalty_cardholders('a1000000-0000-0000-0000-000000000000', null, 50, 0) ->> 'total')::int, 2,
  'the owner sees both cardholders');
select is((public.loyalty_cardholders('a1000000-0000-0000-0000-000000000000', '0002', 50, 0) -> 'rows' -> 0 ->> 'name'), 'Kabir',
  'search by the end of the number');
select is(jsonb_array_length(public.loyalty_activity('a1000000-0000-0000-0000-000000000000', 7) -> 'recent'), 2,
  'activity lists both stamp requests');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select throws_ok($$ select public.loyalty_cardholders('a1000000-0000-0000-0000-000000000000', null, 50, 0) $$,
  '42501', null, 'cashiers don''t see the customer list');
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select throws_ok($$ select public.loyalty_activity('a1000000-0000-0000-0000-000000000000', 7) $$,
  '42501', null, 'another business sees nothing');

select * from finish();
rollback;
