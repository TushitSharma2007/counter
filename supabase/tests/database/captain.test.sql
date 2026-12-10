-- A captain is PIN staff: on the device's list, added by the owner, PIN reset by their manager.
begin;
select plan(5);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a2', 'manager-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a3', 'captain-a@test.local');
insert into public.profiles (id, full_name) values
  ('a0000000-0000-0000-0000-00000000000a', 'Owner'), ('a0000000-0000-0000-0000-0000000000a2', 'Manager');
insert into public.orgs (id, name, slug) values ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a');
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE');
insert into public.memberships (org_id, user_id, role, outlet_ids) values
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a2', 'manager', '{a1000000-0000-0000-0000-0000000000a1}');
update auth.users set raw_app_meta_data = '{"created_by":"a0000000-0000-0000-0000-00000000000a"}', created_at = now()
  where id = 'a0000000-0000-0000-0000-0000000000a3';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select lives_ok($$select public.add_staff('{"orgId":"a1000000-0000-0000-0000-000000000000","userId":"a0000000-0000-0000-0000-0000000000a3","name":"Meena Iyer","role":"captain","outletIds":["a1000000-0000-0000-0000-0000000000a1"],"pin":"7391"}')$$, 'the owner adds a captain');

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a2"}', true);
select lives_ok($$select public.set_staff_pin((select id from public.memberships where user_id = 'a0000000-0000-0000-0000-0000000000a3'), '8264')$$, 'their manager resets the PIN');
select throws_ok($$select public.update_staff(jsonb_build_object('membershipId', (select id from public.memberships where user_id = 'a0000000-0000-0000-0000-0000000000a3'), 'role', 'cashier'))$$, '42501', null, 'but can''t change the role');

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a3"}', true);
select is(private.has_org_role('a1000000-0000-0000-0000-000000000000', '{owner,manager}'), false, 'a captain manages nothing');

reset role;
select ok('captain' = any(private.pin_roles()::text[]), 'and signs in with a PIN');
select * from finish();
rollback;
