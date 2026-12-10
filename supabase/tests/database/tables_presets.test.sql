-- Discount presets (owners) and tables (managers at their outlets); joining two tables moves the
-- kitchen tickets to the order they are billed with.
begin;
select plan(14);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a2', 'manager-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a1', 'cashier-a@test.local'),
  ('b0000000-0000-0000-0000-00000000000b', 'owner-b@test.local');
insert into public.profiles (id, full_name) select id, email from auth.users where email like '%@test.local';
insert into public.orgs (id, name, slug) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a'),
  ('b1000000-0000-0000-0000-000000000000', 'Org B', 'org-b');
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE'),
  ('a1000000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000000', 'A Two', 'ATWO');
insert into public.memberships (org_id, user_id, role, outlet_ids) values
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a2', 'manager', '{a1000000-0000-0000-0000-0000000000a2}'),
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a1', 'cashier', '{a1000000-0000-0000-0000-0000000000a1}'),
  ('b1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-00000000000b', 'owner', '{}');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
select lives_ok($$insert into public.discount_presets (org_id, name, kind, value) values ('a1000000-0000-0000-0000-000000000000', 'Staff', 'percent', 2000)$$, 'the owner adds a preset');
select throws_ok($$insert into public.discount_presets (org_id, name, kind, value) values ('a1000000-0000-0000-0000-000000000000', 'staff', 'percent', 500)$$, '23505', null, 'names are unique, whatever the case');
select throws_ok($$insert into public.discount_presets (org_id, name, kind, value) values ('a1000000-0000-0000-0000-000000000000', 'Huge', 'percent', 20000)$$, '23514', null, 'no more than 100%');
select lives_ok($$insert into public.outlet_tables (org_id, outlet_id, name) values ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '1')$$, 'the owner adds a table');

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a2"}', true);
select lives_ok($$insert into public.outlet_tables (org_id, outlet_id, name) values ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a2', '1')$$, 'a manager adds a table at their outlet');
select throws_ok($$insert into public.outlet_tables (org_id, outlet_id, name) values ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '2')$$, '42501', null, 'but not at another');
select throws_ok($$insert into public.discount_presets (org_id, name, kind, value) values ('a1000000-0000-0000-0000-000000000000', 'Mine', 'percent', 500)$$, '42501', null, 'a manager cannot add presets');

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-0000000000a1"}', true);
select is((select count(*) from public.discount_presets), 1::bigint, 'a cashier reads the presets');
select is((select count(*) from public.outlet_tables), 1::bigint, 'and the tables of their own outlet');
select throws_ok($$insert into public.outlet_tables (org_id, outlet_id, name) values ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1', '9')$$, '42501', null, 'a cashier cannot add tables');

select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-00000000000b"}', true);
select is((select count(*) from public.discount_presets) + (select count(*) from public.outlet_tables), 0::bigint, 'another business sees none of it');

-- Joining tables ---------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-00000000000a"}', true);
create temp table d as select (public.ensure_personal_device('a1000000-0000-0000-0000-0000000000a1', 'Phone') ->> 'deviceId') as id;
create function pg_temp.save(p_order text, p_table text, p_rev int, p_status text, p_kots jsonb) returns jsonb language sql as $$
  select public.save_running_order(jsonb_build_object('deviceId', (select id from d), 'kots', p_kots, 'order', jsonb_build_object(
    'id', p_order, 'outletId', 'a1000000-0000-0000-0000-0000000000a1', 'deviceId', (select id from d), 'orderType', 'dine_in',
    'table', p_table, 'openedAt', now(), 'openedBy', jsonb_build_object('membershipId', null, 'name', 'Owner A'),
    'status', p_status, 'cancelReason', 'Joined with Table 2', 'rev', p_rev)));
$$;
create function pg_temp.kot(p_order text, p_version int) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('id', 'c0000000-0000-0000-0000-000000000001', 'orderId', p_order,
    'deviceId', (select id from d), 'businessDate', current_date, 'seq', 1, 'createdAt', now(), 'version', p_version,
    'createdBy', jsonb_build_object('membershipId', null, 'name', 'Owner A'), 'cancelled', false, 'changes', '[]'::jsonb,
    'items', jsonb_build_array(jsonb_build_object('key', 'x', 'name', 'Tea', 'qty', 1))));
$$;
select pg_temp.save('d0000000-0000-0000-0000-000000000001', '1', 1, 'open', pg_temp.kot('d0000000-0000-0000-0000-000000000001', 1));
select pg_temp.save('d0000000-0000-0000-0000-000000000002', '2', 1, 'open', '[]');
select pg_temp.save('d0000000-0000-0000-0000-000000000001', '1', 2, 'cancelled', '[]');
select is((select status from public.running_orders where id = 'd0000000-0000-0000-0000-000000000001'), 'cancelled', 'the joined order is closed');
select pg_temp.save('d0000000-0000-0000-0000-000000000002', '2', 2, 'open', pg_temp.kot('d0000000-0000-0000-0000-000000000002', 2));
select is((select order_id from public.kots where id = 'c0000000-0000-0000-0000-000000000001'), 'd0000000-0000-0000-0000-000000000002'::uuid, 'its ticket moved to the other table');
select is((select cancelled from public.kots where id = 'c0000000-0000-0000-0000-000000000001'), false, 'and is still being made');

select * from finish();
rollback;
