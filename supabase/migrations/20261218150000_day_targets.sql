-- Daily sales target (18 Dec 2026): besides the week's target, the owner can set an outlet's
-- target for one day (a busy Saturday, a festival). That day is measured against its own target;
-- other days still get a seventh of the week's. A day target works with no week target too.
-- The dashboard, the outlet's sheet (Target tab), the owner dashboard sheet and the daily summary
-- all read it through private.target_days and sales_targets_on.

create table public.day_targets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  outlet_id uuid not null,
  day date not null,
  target_paise bigint not null check (target_paise > 0 and target_paise <= 100000000000),
  set_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (outlet_id, day),
  foreign key (outlet_id, org_id) references public.outlets (id, org_id) on delete cascade
);
comment on table public.day_targets is
  'Sales target for an outlet for one business day, in paise; takes the place of a seventh of the week''s.';
create index day_targets_org_id_idx on public.day_targets (org_id);
create index day_targets_created_at_idx on public.day_targets (created_at);

alter table public.day_targets enable row level security;
create policy "staff read day targets at their outlets" on public.day_targets
  for select to authenticated using (private.can_access_outlet(outlet_id));
create policy "owners set day targets" on public.day_targets
  for insert to authenticated with check (private.has_org_role(org_id, '{owner}'));
create policy "owners change day targets" on public.day_targets
  for update to authenticated
  using (private.has_org_role(org_id, '{owner}'))
  with check (private.has_org_role(org_id, '{owner}'));
create policy "owners remove day targets" on public.day_targets
  for delete to authenticated using (private.has_org_role(org_id, '{owner}'));
grant select, insert, update, delete on public.day_targets to authenticated;

create trigger day_targets_back_office_lock before insert or update or delete on public.day_targets
  for each row execute function private.guard_back_office();
create trigger day_targets_touch before update on public.day_targets
  for each row execute function private.touch_sales_target();

-- One row per business day: the week's target (set that week, or carried from the last one), the
-- day's target (its own, or a seventh of the week's), the day's sales and the week's so far.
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
      (select x.target_paise from public.day_targets x
       where x.outlet_id = p_outlet and x.day = d.day) as day_target,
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
      'dayTargetPaise', coalesce(t.day_target, round(t.target / 7.0)::bigint),
      'dayTargetSet', t.day_target is not null,
      'salesPaise', t.day_sales,
      'weekSalesPaise', t.week_sales
    ) order by t.day), '[]'::jsonb)
  from t;
$$;

-- For the dashboard: every outlet the person sees, on one business day, with that day's target.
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
      'dayTargetPaise', (select d.target_paise from public.day_targets d
        where d.outlet_id = o.id and d.day = p_day),
      'daySalesPaise', (select coalesce(sum(b.total_paise), 0) from public.orders b
        where b.outlet_id = o.id and b.status = 'paid' and b.business_date = p_day),
      'weekSalesPaise', (select coalesce(sum(b.total_paise), 0) from public.orders b
        where b.outlet_id = o.id and b.status = 'paid'
          and b.business_date between w.start and p_day)
    ) order by o.name), '[]'::jsonb)
  from o cross join w;
$$;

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

-- The daily summary also reports outlets that have only a day target.
select pg_temp.patch('public.daily_summary(uuid,date)',
  $$and t.row ->> 'weekTargetPaise' is not null$$,
  $$and t.row ->> 'dayTargetPaise' is not null$$);
