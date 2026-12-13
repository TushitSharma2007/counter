-- NFC stamps get a write password for their tag; owners and managers read it, nobody else.
begin;
select plan(5);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a1', 'cashier-a@test.local'),
  ('b0000000-0000-0000-0000-00000000000b', 'owner-b@test.local');
insert into public.profiles (id, full_name) select id, email from auth.users where email like '%@test.local';
insert into public.orgs (id, name, slug) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a'),
  ('b1000000-0000-0000-0000-000000000000', 'Org B', 'org-b');
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE');
insert into public.memberships (org_id, user_id, role, outlet_ids) values
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a1', 'cashier', '{a1000000-0000-0000-0000-0000000000a1}'),
  ('b1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-00000000000b', 'owner', '{}');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select matches(public.loyalty_add_stamp_point('a1000000-0000-0000-0000-0000000000a1', 'nfc_basic', 'Counter') ->> 'tagPassword',
  '^[0-9A-F]{8}$', 'an NFC stamp gets a password for its tag');
select is(public.loyalty_add_stamp_point('a1000000-0000-0000-0000-0000000000a1', 'qr_rotating', 'Screen') ->> 'tagPassword',
  null, 'a QR screen needs none');
select is((select count(tag_password) from public.loyalty_stamp_points), 1::bigint, 'the owner reads it again later');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select is((select count(*) from public.loyalty_stamp_points), 0::bigint, 'a cashier doesn''t');
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select is((select count(*) from public.loyalty_stamp_points), 0::bigint, 'nor another business');

select * from finish();
rollback;
