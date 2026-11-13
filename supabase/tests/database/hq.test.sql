-- Counter HQ: only the secret key (service_role) reaches hq_* functions, a new café gets a
-- customer ID with its owner and first period in one go, owners can't edit their own plan, and
-- the subscription state moves from active to grace to locked.
begin;
select plan(17);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a1', 'cashier-a1@test.local'),
  ('c0000000-0000-0000-0000-00000000000c', 'new-owner@test.local');

-- An existing business, for the "owners can't change their plan" checks.
insert into public.profiles (id, full_name) values
  ('a0000000-0000-0000-0000-00000000000a', 'Owner A'),
  ('a0000000-0000-0000-0000-0000000000a1', 'Cashier A1');
insert into public.orgs (id, name, slug) values ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a');
insert into public.memberships (org_id, user_id, role) values
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner'),
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a1', 'cashier');

select matches((select customer_code from public.orgs where slug = 'org-a'), '^C-[0-9]{4,}$',
  'every business gets a customer ID');

-- Nobody but the secret key -------------------------------------------------------------------
set local role anon;
select throws_ok('select public.hq_list_cafes()', '42501', null, 'anon can''t list cafés');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select throws_ok('select public.hq_list_cafes()', '42501', null, 'nor can a signed-in owner');
select throws_ok($$select public.hq_save_period('{"orgId":"a1000000-0000-0000-0000-000000000000","startsOn":"2026-01-01","endsOn":"2099-01-01","amountPaise":0}')$$,
  '42501', null, 'an owner can''t give themselves a subscription');
select throws_ok($$update public.orgs set modules = '{pos,loyalty,inventory}' where slug = 'org-a'$$,
  '42501', null, 'an owner can''t switch on modules');
select lives_ok($$update public.orgs set name = 'Org A Cafe' where slug = 'org-a'$$,
  'but can still edit their business name');
select is(public.my_subscription('a1000000-0000-0000-0000-000000000000') ->> 'state', 'none',
  'no subscription set up yet');
reset role;

-- HQ signs up a new café ----------------------------------------------------------------------
set local role service_role;
select is(jsonb_typeof(public.hq_create_cafe($${
  "name": "Bean There Café", "ownerUserId": "c0000000-0000-0000-0000-00000000000c",
  "ownerName": "Meera Iyer", "ownerPhone": "+919876543210", "gstScheme": "composition",
  "modules": ["pos", "multi_outlet"],
  "outlets": [{"name": "MP Nagar", "code": "mpn", "city": "Bhopal"}, {"name": "Kolar Road", "code": "KLR"}],
  "period": {"startsOn": "2026-11-01", "endsOn": "2099-12-31", "amountPaise": 0, "note": "Trial"}
}$$) -> 'customerCode'), 'string', 'a new café gets its customer ID');
select is((select count(*) from public.outlets o join public.orgs g on g.id = o.org_id where g.name = 'Bean There Café'),
  2::bigint, 'with both outlets');
select is((select o.code from public.outlets o join public.orgs g on g.id = o.org_id where g.name = 'Bean There Café' and o.name = 'MP Nagar'),
  'MPN', 'outlet codes are upper-cased');
select matches((select slug from public.orgs where name = 'Bean There Café'), '^bean-there-caf-[0-9]+$',
  'and a unique slug');
select throws_ok($$select public.hq_create_cafe('{"name":"Again","ownerUserId":"c0000000-0000-0000-0000-00000000000c","ownerName":"Meera","outlets":[{"name":"X","code":"XX"}],"period":{"startsOn":"2026-11-01","endsOn":"2026-12-01","amountPaise":0}}')$$,
  '23505', null, 'one owner login belongs to one business');
select is(jsonb_array_length(public.hq_list_cafes()), (select count(*)::int from public.orgs), 'HQ lists every café');

-- Lapsing: ended 3 days ago is grace (7 days), ended 10 days ago is locked.
update public.subscription_periods set ends_on = (now() at time zone 'Asia/Kolkata')::date - 3,
  starts_on = '2026-01-01'
where org_id = (select id from public.orgs where name = 'Bean There Café');
select is(public.hq_cafe((select id from public.orgs where name = 'Bean There Café')) -> 'subscription' ->> 'state',
  'grace', 'three days after the end is grace');
update public.subscription_periods set ends_on = (now() at time zone 'Asia/Kolkata')::date - 10
where org_id = (select id from public.orgs where name = 'Bean There Café');
select is(public.hq_cafe((select id from public.orgs where name = 'Bean There Café')) -> 'subscription' ->> 'state',
  'locked', 'after the grace days, the back office locks');
reset role;

-- The owner sees their own state; a stranger can't ask.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-0000-0000-00000000000c"}', true);
select is(public.my_subscription((select id from public.orgs where name = 'Bean There Café')) ->> 'state',
  'locked', 'the owner sees it too');
select throws_ok($$select public.my_subscription('a1000000-0000-0000-0000-000000000000')$$,
  '42501', null, 'but not another business''s');
reset role;

select * from finish();
rollback;
