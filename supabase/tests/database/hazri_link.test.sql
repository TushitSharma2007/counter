-- Hazri link: only the server saves or reads the key; owners see which shop each outlet is.
begin;
select plan(7);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a1', 'cashier-a1@test.local');
insert into public.profiles (id, full_name) values
  ('a0000000-0000-0000-0000-00000000000a', 'Owner A'), ('a0000000-0000-0000-0000-0000000000a1', 'Cashier A1');
insert into public.orgs (id, name, slug) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a'),
  ('b1000000-0000-0000-0000-000000000000', 'Org B', 'org-b');
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE'),
  ('b1000000-0000-0000-0000-0000000000b1', 'b1000000-0000-0000-0000-000000000000', 'B One', 'BONE');
insert into public.memberships (org_id, user_id, role, outlet_ids) values
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a1', 'cashier', '{a1000000-0000-0000-0000-0000000000a1}');

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select lives_ok($$select public.hazri_link_save('a1000000-0000-0000-0000-000000000000',
  'hzk_' || repeat('ab', 24), 'Coffee Century',
  '[{"outletId":"a1000000-0000-0000-0000-0000000000a1","shopId":"5e000000-0000-0000-0000-000000000001","shopName":"10 No."}]')$$,
  'HQ saves the key and the outlet''s shop');
select throws_ok($$select public.hazri_link_save('a1000000-0000-0000-0000-000000000000', null, null,
  '[{"outletId":"b1000000-0000-0000-0000-0000000000b1","shopId":"5e000000-0000-0000-0000-000000000001","shopName":"x"}]')$$,
  '22023', null, 'not another café''s outlet');
select is(public.hazri_link_get('a1000000-0000-0000-0000-000000000000') -> 'outlets' -> 0 ->> 'shopName',
  '10 No.', 'the sync reads it');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select is((select shop_name from public.outlet_hazri), '10 No.', 'the owner sees the outlet''s Hazri shop');
select throws_ok($$select public.hazri_link_get('a1000000-0000-0000-0000-000000000000')$$, '42501', null,
  'but never the key');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select is((select count(*)::int from public.outlet_hazri), 0, 'a cashier sees nothing');
select throws_ok($$select public.hazri_link_save('a1000000-0000-0000-0000-000000000000', null, null, '[]')$$,
  '42501', null, 'and can''t change it');
reset role;

select * from finish();
rollback;
