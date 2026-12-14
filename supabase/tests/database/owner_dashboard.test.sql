-- The owner dashboard sheet: kept per café, owners read it, only the server writes it.
begin;
select plan(3);

select has_column('public', 'org_sheets', 'dashboard_spreadsheet_id', 'org_sheets keeps the dashboard sheet');

insert into public.orgs (id, name, slug) values ('00000000-0000-0000-0000-0000000d0a01', 'Dash Org', 'dash-org');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000d0a02', 'dash-owner@example.com');
insert into public.profiles (id, full_name) values ('00000000-0000-0000-0000-0000000d0a02', 'Dash Owner');
insert into public.memberships (org_id, user_id, role, outlet_ids)
values ('00000000-0000-0000-0000-0000000d0a01', '00000000-0000-0000-0000-0000000d0a02', 'owner', '{}');
insert into public.org_sheets (org_id, folder_id, dashboard_spreadsheet_id)
values ('00000000-0000-0000-0000-0000000d0a01', 'folder-0000001', 'dash-0000001');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0a02","role":"authenticated"}', true);

select is(
  (select dashboard_spreadsheet_id from public.org_sheets
   where org_id = '00000000-0000-0000-0000-0000000d0a01'),
  'dash-0000001', 'the owner sees the dashboard sheet');

select throws_ok(
  $$update public.org_sheets set dashboard_spreadsheet_id = 'dash-0000002'
    where org_id = '00000000-0000-0000-0000-0000000d0a01'$$,
  '42501', null, 'only the server writes it');

select * from finish();
rollback;
