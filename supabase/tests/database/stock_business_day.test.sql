-- Stock moved with no date of its own lands on the org's business day (day close hour), not the
-- calendar date: a wastage at 1 am belongs to the day before.
begin;
select plan(3);

insert into public.orgs (id, name, slug, day_close_hour) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a', 4);
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE');
insert into public.raw_materials (id, org_id, name, unit) values
  ('e0000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'Milk', 'ml');

-- 1:30 am in India on 9 Dec: still the business day of 8 Dec.
insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise, created_at)
values ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
        'e0000000-0000-0000-0000-0000000000a1', 'wastage', -100, 0, '2026-12-08 20:00:00+00');
select is((select business_date from public.stock_movements where kind = 'wastage' and raw_material_id = 'e0000000-0000-0000-0000-0000000000a1'), '2026-12-08'::date,
  'a wastage after midnight and before day close is on the day before');

-- 5 am: the new business day.
insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise, created_at)
values ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
        'e0000000-0000-0000-0000-0000000000a1', 'count', 50, 0, '2026-12-08 23:30:00+00');
select is((select business_date from public.stock_movements where kind = 'count' and raw_material_id = 'e0000000-0000-0000-0000-0000000000a1'), '2026-12-09'::date,
  'after day close it is the new day');

-- A date passed in (sales, purchases) is kept.
insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise, created_at, business_date)
values ('a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
        'e0000000-0000-0000-0000-0000000000a1', 'opening', 10, 0, '2026-12-08 20:00:00+00', '2026-12-01');
select is((select business_date from public.stock_movements where kind = 'opening' and raw_material_id = 'e0000000-0000-0000-0000-0000000000a1'), '2026-12-01'::date,
  'a business date given is kept');

select * from finish();
rollback;
