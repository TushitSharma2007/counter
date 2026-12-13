-- Weekly sales target (14 Dec 2026): the owner sets each outlet's sales target for the week every
-- Sunday. Each day is measured against a seventh of it, and the week so far against the whole.
-- A week with no target set keeps the last one, so a missed Sunday doesn't blank the numbers.
-- Shown on the dashboard, in the outlet's sheet (Target tab) and in the daily summary.

create table public.sales_targets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  outlet_id uuid not null,
  week_start date not null check (extract(dow from week_start) = 0),
  target_paise bigint not null check (target_paise > 0 and target_paise <= 100000000000),
  set_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (outlet_id, week_start),
  foreign key (outlet_id, org_id) references public.outlets (id, org_id) on delete cascade
);
comment on table public.sales_targets is
  'Sales target for an outlet for the week starting week_start (a Sunday), in paise.';
create index sales_targets_org_id_idx on public.sales_targets (org_id);
create index sales_targets_created_at_idx on public.sales_targets (created_at);

alter table public.sales_targets enable row level security;
create policy "staff read targets at their outlets" on public.sales_targets
  for select to authenticated using (private.can_access_outlet(outlet_id));
create policy "owners set targets" on public.sales_targets
  for insert to authenticated with check (private.has_org_role(org_id, '{owner}'));
create policy "owners change targets" on public.sales_targets
  for update to authenticated
  using (private.has_org_role(org_id, '{owner}'))
  with check (private.has_org_role(org_id, '{owner}'));
create policy "owners remove targets" on public.sales_targets
  for delete to authenticated using (private.has_org_role(org_id, '{owner}'));
grant select, insert, update, delete on public.sales_targets to authenticated;

create trigger sales_targets_back_office_lock before insert or update or delete on public.sales_targets
  for each row execute function private.guard_back_office();

create or replace function private.touch_sales_target() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.set_by := auth.uid();
  return new;
end;
$$;
create trigger sales_targets_touch before update on public.sales_targets
  for each row execute function private.touch_sales_target();

-- The Sunday a business day's week starts on.
create or replace function private.week_start(p_day date) returns date
language sql immutable set search_path = '' as $$
  select p_day - extract(dow from p_day)::int;
$$;

-- One row per business day: the week's target (set that week, or carried from the last one),
-- a seventh of it for the day, the day's sales and the week's sales up to that day.
create or replace function private.target_days(p_outlet uuid, p_from date, p_to date)
returns jsonb
language sql stable
set search_path = ''
as $$
  with days as (
    select d::date as day, private.week_start(d::date) as week_start
    from generate_series(p_from, p_to, interval '1 day') d
  ),
  sales as (
    select o.business_date as day, sum(o.total_paise) as paise
    from public.orders o
    where o.outlet_id = p_outlet and o.status = 'paid'
      and o.business_date between private.week_start(p_from) and p_to
    group by o.business_date
  ),
  t as (
    select d.day, d.week_start,
      (select s.target_paise from public.sales_targets s
       where s.outlet_id = p_outlet and s.week_start <= d.week_start
       order by s.week_start desc limit 1) as target,
      exists (select 1 from public.sales_targets s
              where s.outlet_id = p_outlet and s.week_start = d.week_start) as set_this_week,
      coalesce((select x.paise from sales x where x.day = d.day), 0) as day_sales,
      coalesce((select sum(x.paise) from sales x
                where x.day between d.week_start and d.day), 0) as week_sales
    from days d
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'day', t.day,
      'weekStart', t.week_start,
      'weekTargetPaise', t.target,
      'setThisWeek', t.set_this_week,
      'dayTargetPaise', round(t.target / 7.0)::bigint,
      'salesPaise', t.day_sales,
      'weekSalesPaise', t.week_sales
    ) order by t.day), '[]'::jsonb)
  from t;
$$;

-- For the dashboard: every outlet the person sees, on one business day. Reads through their own
-- access (security invoker), so a manager sees only their outlets.
create or replace function public.sales_targets_on(p_org uuid, p_day date)
returns jsonb
language sql stable
set search_path = ''
as $$
  with o as (
    select x.id, x.name from public.outlets x
    where x.org_id = p_org and x.is_active and not x.is_store
  ),
  w as (select private.week_start(p_day) as start)
  select coalesce(jsonb_agg(jsonb_build_object(
      'outletId', o.id,
      'outletName', o.name,
      'weekStart', w.start,
      'weekTargetPaise', (select s.target_paise from public.sales_targets s
        where s.outlet_id = o.id and s.week_start <= w.start order by s.week_start desc limit 1),
      'setThisWeek', exists (select 1 from public.sales_targets s
        where s.outlet_id = o.id and s.week_start = w.start),
      'daySalesPaise', (select coalesce(sum(b.total_paise), 0) from public.orders b
        where b.outlet_id = o.id and b.status = 'paid' and b.business_date = p_day),
      'weekSalesPaise', (select coalesce(sum(b.total_paise), 0) from public.orders b
        where b.outlet_id = o.id and b.status = 'paid'
          and b.business_date between w.start and p_day)
    ) order by o.name), '[]'::jsonb)
  from o cross join w;
$$;
grant execute on function private.week_start(date) to authenticated;
revoke execute on function public.sales_targets_on(uuid, date) from public, anon;
grant execute on function public.sales_targets_on(uuid, date) to authenticated;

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

-- The outlet's sheet gets a Target tab.
select pg_temp.patch('public.outlet_sheet_export(uuid)',
  $$'orgName', v_org.name,$$,
  $$'orgName', v_org.name,
    'targets', private.target_days(p_outlet, v_from, v_to),$$);

-- The daily summary says how each outlet did against its target.
select pg_temp.patch('public.daily_summary(uuid,date)',
  $$      'rewards', ($$,
  $$      'targets', coalesce((
        select jsonb_agg(t.row || jsonb_build_object('outletName', x.name) order by x.name)
        from public.outlets x
        cross join lateral jsonb_array_elements(private.target_days(x.id, p_day, p_day)) t(row)
        where x.org_id = p_org and not x.is_store and x.is_active
          and t.row ->> 'weekTargetPaise' is not null), '[]'::jsonb),
      'rewards', ($$);
