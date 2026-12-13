-- Cup closing, built in (Coffee Century's "cup closing" Excel, 14 Dec 2026).
--
-- A cup is a stock material marked "cup" (pieces). Each drink's recipe holds its cup, so a sale
-- takes it out of stock like any other material, and the store sending cups is a transfer.
-- Staff count the cups at opening and at closing; each count sets stock to what was counted and
-- keeps what Counter expected, so the sheet shows both side by side:
--   last night (P.C) · from the store · should be at opening (T.O.C) · counted at opening (A.T.C)
--   · sold (PET) · wasted (W.C) · counted at closing (R.C) · should be at closing · difference.
-- Wasted cups: a drink taken off its KOT after the kitchen made it (ready or served) wastes its
-- cup by itself; staff mark more (damaged, used for something else) at the counter.
-- Counting and wasting cups is counter work, so the subscription lock never stops it.

alter table public.raw_materials add column is_cup boolean not null default false;
alter table public.raw_materials add constraint raw_materials_cup_in_pieces check (not is_cup or unit = 'pc');
comment on column public.raw_materials.is_cup is
  'A cup: counted at opening and closing, and on the Cups tab of the outlet''s sheet.';

-- Lets a counter send the same wasted cup twice (a retry) without it counting twice.
alter table public.stock_movements add column client_id uuid;
create unique index stock_movements_client_id_key on public.stock_movements (client_id) where client_id is not null;

create table public.cup_counts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  outlet_id uuid not null,
  business_date date not null,
  kind text not null check (kind in ('opening', 'closing')),
  raw_material_id uuid not null,
  counted integer not null check (counted between 0 and 100000),
  -- What Counter expected just before the first count of the day (a recount keeps it).
  expected numeric(14, 3) not null,
  counted_by uuid,
  counted_by_name text check (length(counted_by_name) <= 60),
  device_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (outlet_id, business_date, kind, raw_material_id),
  foreign key (outlet_id, org_id) references public.outlets (id, org_id) on delete cascade,
  foreign key (raw_material_id, org_id) references public.raw_materials (id, org_id) on delete cascade
);
create index cup_counts_org_id_idx on public.cup_counts (org_id);
create index cup_counts_outlet_day_idx on public.cup_counts (outlet_id, business_date);
create index cup_counts_created_at_idx on public.cup_counts (created_at);
alter table public.cup_counts enable row level security;
create policy "staff read their outlets' cup counts" on public.cup_counts for select to authenticated
  using (private.can_access_outlet(outlet_id));
revoke insert, update, delete on public.cup_counts from anon, authenticated;

-- Cup work passes the subscription lock (counter work, like sales).
create or replace function private.guard_stock_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind in ('sale', 'void') or current_setting('counter.cup_work', true) = 'on' then
    return new;
  end if;
  return private.guard_back_office_row(new.org_id, new);
end;
$$;

-- The business day it is now at an outlet's business.
create function private.business_day_now(p_org uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select ((now() at time zone 'Asia/Kolkata') - make_interval(hours => o.day_close_hour))::date
  from public.orgs o where o.id = p_org;
$$;

-- The cups one of an item uses: the size's recipe when it has one, else the item's, plus add-ons.
create function private.recipe_cups(p_item uuid, p_variant uuid, p_modifiers jsonb)
returns table (raw_material_id uuid, qty numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select r.raw_material_id, sum(r.qty)
  from (
    select rl.raw_material_id, rl.qty from public.recipe_lines rl
    where rl.item_id = p_item
      and (case when p_variant is not null and exists (
                  select 1 from public.recipe_lines x where x.item_id = p_item and x.variant_id = p_variant)
                then rl.variant_id = p_variant else rl.variant_id is null end)
    union all
    select rl.raw_material_id, rl.qty from public.recipe_lines rl
    where rl.modifier_id in (
      select (m ->> 'id')::uuid from jsonb_array_elements(coalesce(p_modifiers, '[]')) m
      where (m ->> 'id') ~ '^[0-9a-f-]{36}$')
  ) r
  join public.raw_materials m on m.id = r.raw_material_id and m.is_cup
  group by r.raw_material_id;
$$;

-- The cups at an outlet with where they stand today, for the counter's count screen.
create function public.outlet_cups(p_outlet uuid, p_device uuid default null, p_secret text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_day date;
begin
  perform private.check_outlet_access(p_outlet, p_device, p_secret);
  select org_id into v_org from public.outlets where id = p_outlet;
  v_day := private.business_day_now(v_org);
  return jsonb_build_object('day', v_day, 'cups', coalesce((
    select jsonb_agg(jsonb_build_object(
      'materialId', m.id, 'name', m.name,
      'stock', coalesce((select sum(qty) from public.stock_movements s
                         where s.outlet_id = p_outlet and s.raw_material_id = m.id), 0),
      'opening', (select jsonb_build_object('counted', c.counted, 'expected', c.expected, 'by', c.counted_by_name,
                                            'at', c.updated_at)
                  from public.cup_counts c where c.outlet_id = p_outlet and c.business_date = v_day
                    and c.kind = 'opening' and c.raw_material_id = m.id),
      'closing', (select jsonb_build_object('counted', c.counted, 'expected', c.expected, 'by', c.counted_by_name,
                                            'at', c.updated_at)
                  from public.cup_counts c where c.outlet_id = p_outlet and c.business_date = v_day
                    and c.kind = 'closing' and c.raw_material_id = m.id)
    ) order by m.name)
    from public.raw_materials m where m.org_id = v_org and m.is_cup and m.is_active
  ), '[]'::jsonb));
end;
$$;

-- Opening or closing count: p = { outletId, kind, counts: [{ materialId, counted }], by: { membershipId, name } }.
-- Stock becomes what was counted; the first count of the day keeps what Counter expected.
create function public.count_cups(p jsonb, p_device uuid default null, p_secret text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_outlet public.outlets;
  v_day date;
  v_kind text := p ->> 'kind';
  v_line jsonb;
  v_material public.raw_materials;
  v_counted int;
  v_now numeric;
  v_n int := 0;
begin
  perform private.check_outlet_access((p ->> 'outletId')::uuid, p_device, p_secret);
  select * into v_outlet from public.outlets where id = (p ->> 'outletId')::uuid;
  if v_kind not in ('opening', 'closing') then
    raise exception 'Opening or closing count?' using errcode = '22023';
  end if;
  v_day := private.business_day_now(v_outlet.org_id);
  perform set_config('counter.cup_work', 'on', true);
  for v_line in select * from jsonb_array_elements(coalesce(p -> 'counts', '[]')) loop
    select * into v_material from public.raw_materials
    where id = (v_line ->> 'materialId')::uuid and org_id = v_outlet.org_id and is_cup;
    if v_material.id is null then
      raise exception 'That isn''t one of this café''s cups.' using errcode = '22023';
    end if;
    v_counted := (v_line ->> 'counted')::int;
    if v_counted is null or v_counted < 0 then
      raise exception 'Count can''t be negative.' using errcode = '22023';
    end if;
    select coalesce(sum(qty), 0) into v_now from public.stock_movements
    where outlet_id = v_outlet.id and raw_material_id = v_material.id;
    insert into public.cup_counts (org_id, outlet_id, business_date, kind, raw_material_id, counted, expected,
                                   counted_by, counted_by_name, device_id)
    values (v_outlet.org_id, v_outlet.id, v_day, v_kind, v_material.id, v_counted, v_now,
            private.member_of(v_outlet.org_id, p -> 'by' ->> 'membershipId'),
            left(nullif(trim(coalesce(p -> 'by' ->> 'name', '')), ''), 60), p_device)
    on conflict (outlet_id, business_date, kind, raw_material_id) do update
      set counted = excluded.counted, counted_by = excluded.counted_by,
          counted_by_name = excluded.counted_by_name, device_id = excluded.device_id, updated_at = now();
    if v_counted <> v_now then
      insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise, reason,
                                          business_date)
      values (v_outlet.org_id, v_outlet.id, v_material.id, 'count', v_counted - v_now,
              v_material.cost_paise_per_unit, initcap(v_kind) || ' cup count', v_day);
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- Cups thrown away: p = { outletId, materialId, qty, reason, clientId }.
create function public.waste_cups(p jsonb, p_device uuid default null, p_secret text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_outlet public.outlets;
  v_material public.raw_materials;
  v_qty int := (p ->> 'qty')::int;
  v_reason text := left(nullif(trim(coalesce(p ->> 'reason', '')), ''), 120);
begin
  perform private.check_outlet_access((p ->> 'outletId')::uuid, p_device, p_secret);
  select * into v_outlet from public.outlets where id = (p ->> 'outletId')::uuid;
  select * into v_material from public.raw_materials
  where id = (p ->> 'materialId')::uuid and org_id = v_outlet.org_id and is_cup;
  if v_material.id is null then
    raise exception 'That isn''t one of this café''s cups.' using errcode = '22023';
  end if;
  if v_qty is null or v_qty not between 1 and 500 then
    raise exception 'How many cups?' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Say why they were thrown away.' using errcode = '22023';
  end if;
  perform set_config('counter.cup_work', 'on', true);
  insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise, reason,
                                      client_id, business_date)
  values (v_outlet.org_id, v_outlet.id, v_material.id, 'wastage', -v_qty, v_material.cost_paise_per_unit,
          v_reason, (p ->> 'clientId')::uuid, private.business_day_now(v_outlet.org_id))
  on conflict (client_id) where client_id is not null do nothing;
  return true;
end;
$$;

-- One row per day per cup, for the sheet and the Cups report.
create function private.cup_rows(p_outlet uuid, p_from date, p_to date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'day', d.day, 'cup', m.name,
    'lastNight', coalesce((select sum(qty) from public.stock_movements s
                           where s.outlet_id = p_outlet and s.raw_material_id = m.id and s.business_date < d.day), 0),
    'fromStore', coalesce(mv.received, 0),
    'openingExpected', op.expected, 'openingCounted', op.counted,
    'sold', coalesce(mv.sold, 0), 'wasted', coalesce(mv.wasted, 0),
    'closingExpected', cl.expected, 'closingCounted', cl.counted
  ) order by d.day desc, m.name), '[]'::jsonb)
  from generate_series(p_from, p_to, interval '1 day') as d0(x)
  cross join lateral (select d0.x::date as day) d
  join public.outlets o on o.id = p_outlet
  join public.raw_materials m on m.org_id = o.org_id and m.is_cup
  left join lateral (
    select sum(qty) filter (where kind in ('transfer_in', 'transfer_out', 'purchase', 'opening')) as received,
           -sum(qty) filter (where kind in ('sale', 'void')) as sold,
           -sum(qty) filter (where kind = 'wastage') as wasted,
           count(*) as n
    from public.stock_movements s
    where s.outlet_id = p_outlet and s.raw_material_id = m.id and s.business_date = d.day
  ) mv on true
  left join public.cup_counts op on op.outlet_id = p_outlet and op.raw_material_id = m.id
    and op.business_date = d.day and op.kind = 'opening'
  left join public.cup_counts cl on cl.outlet_id = p_outlet and cl.raw_material_id = m.id
    and cl.business_date = d.day and cl.kind = 'closing'
  where mv.n > 0 or op.id is not null or cl.id is not null;
$$;

create function public.cup_report(p_outlet uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.can_access_outlet(p_outlet) then
    raise exception 'You don''t work at this outlet.' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 92 then
    raise exception 'Pick up to three months.' using errcode = '22023';
  end if;
  return private.cup_rows(p_outlet, p_from, p_to);
end;
$$;

revoke all on function private.business_day_now, private.recipe_cups, private.cup_rows
  from public, anon, authenticated;
revoke all on function public.outlet_cups, public.count_cups, public.waste_cups, public.cup_report from public;
grant execute on function public.outlet_cups, public.count_cups, public.waste_cups to anon, authenticated;
grant execute on function public.cup_report to authenticated;

create or replace function pg_temp.patch(fn regprocedure, old text, new text) returns void
language plpgsql as $$
declare
  def text := pg_get_functiondef(fn);
  n int := (length(def) - length(replace(def, old, ''))) / length(old);
begin
  if n <> 1 then
    raise exception 'patch of %: found % times: %', fn, n, old;
  end if;
  execute replace(def, old, new);
end;
$$;

-- A drink taken off after the kitchen made it: its cup is wasted.
select pg_temp.patch('public.save_running_order(jsonb,text)',
  $$          'unapproved', v_old.kitchen_status in ('ready', 'served') and v_approver is null
        )
      );
$$,
  $$          'unapproved', v_old.kitchen_status in ('ready', 'served') and v_approver is null
        )
      );
      if v_old.kitchen_status in ('ready', 'served') then
        perform set_config('counter.cup_work', 'on', true);
        insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise, reason,
                                            business_date)
        select v_device.org_id, v_device.outlet_id, c.raw_material_id, 'wastage', -sum(c.qty * (r ->> 'qty')::numeric),
               max(m.cost_paise_per_unit), 'Taken off KOT ' || coalesce(v_kot ->> 'seq', '') || ' after it was made',
               private.business_day_now(v_device.org_id)
        from jsonb_array_elements(coalesce(v_change -> 'removed', '[]')) r
        join lateral (select it from jsonb_array_elements(v_old.items) it where it ->> 'key' = r ->> 'key' limit 1) line on true
        cross join lateral private.recipe_cups((line.it ->> 'itemId')::uuid,
                                               (line.it -> 'variant' ->> 'id')::uuid, line.it -> 'modifiers') c
        join public.raw_materials m on m.id = c.raw_material_id
        where (r ->> 'qty')::numeric > 0 and (line.it ->> 'itemId') ~ '^[0-9a-f-]{36}$'
        group by c.raw_material_id
        having sum(c.qty * (r ->> 'qty')::numeric) > 0;
      end if;
$$);

-- The outlet's sheet gets a Cups tab.
select pg_temp.patch('public.outlet_sheet_export(uuid)',
  $$'orgName', v_org.name,$$,
  $$'orgName', v_org.name,
    'cups', private.cup_rows(p_outlet, v_from, v_to),$$);

-- Stock needs counted "today" by the calendar, but stock lands on the business day: after
-- midnight and before day close, a day's use was spread over two days.
select pg_temp.patch('public.stock_needs(uuid)',
  $$v_today date := (now() at time zone 'Asia/Kolkata')::date;$$,
  $$v_today date := private.business_day_now(v_outlet.org_id);$$);
