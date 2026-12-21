-- Forgotten drawers (CLAUDE.md §13, 21 Dec 2026). Coffee Century's counters billed for days on
-- drawers never closed, so every bill went on the first day and nobody could see it from here.
--
-- * Counters report what they hold (queued, refused, the open drawer's day) after each sync, so
--   the owner and the seller can see a stuck counter without going to it.
-- * outlet_status: an outlet's day is today unless a drawer is still on yesterday (a late night);
--   drawers left open from before that show as oldDrawers, and refused entries as syncFailed.

alter table public.devices
  add column sync_report jsonb,
  add column sync_reported_at timestamptz;

create function public.report_device_sync(p_device_id uuid, p jsonb, p_secret text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_device public.devices := private.authorised_device(p_device_id, p_secret);
  v_problems jsonb := coalesce(p -> 'problems', '[]');
begin
  if jsonb_typeof(p) <> 'object'
     or jsonb_typeof(p -> 'queued') <> 'number' or jsonb_typeof(p -> 'failed') <> 'number'
     or (p ->> 'queued')::numeric not between 0 and 100000
     or (p ->> 'failed')::numeric not between 0 and 100000
     or (p ? 'openDay' and jsonb_typeof(p -> 'openDay') <> 'null'
         and (p ->> 'openDay') !~ '^\d{4}-\d{2}-\d{2}$')
     or jsonb_typeof(v_problems) <> 'array' or jsonb_array_length(v_problems) > 5 then
    raise exception 'Bad sync report.' using errcode = '22023';
  end if;
  update public.devices set
    sync_report = jsonb_build_object(
      'queued', (p ->> 'queued')::int,
      'failed', (p ->> 'failed')::int,
      'openDay', p -> 'openDay',
      'problems', (select coalesce(jsonb_agg(left(e #>> '{}', 200)), '[]') from jsonb_array_elements(v_problems) e)),
    sync_reported_at = now(),
    last_seen_at = now()
  where id = v_device.id;
end;
$$;
revoke all on function public.report_device_sync from public;
grant execute on function public.report_device_sync to anon, authenticated;

create or replace function public.outlet_status(p_org uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with o as (
    select x.*, coalesce(
      -- A late night stays on the day it started, through the next day at most (billingDay).
      (select max(s.business_date) from public.shifts s
       where s.outlet_id = x.id and s.closed_at is null and s.business_date >= t.today - 1),
      t.today) as day, t.today
    from private.watched_outlets(p_org) x join public.orgs g on g.id = x.org_id
    cross join lateral (
      select ((now() at time zone 'Asia/Kolkata') - make_interval(hours => g.day_close_hour))::date as today
    ) t
  )
  select jsonb_build_object(
    'outlets', coalesce((select jsonb_agg(jsonb_build_object(
      'id', o.id, 'name', o.name, 'code', o.code, 'day', o.day,
      'opensAt', o.opens_at, 'closesAt', o.closes_at,
      'openedAt', (select min(s.opened_at) from public.shifts s where s.outlet_id = o.id and s.business_date = o.day),
      'openDrawers', (select count(*) from public.shifts s
                      where s.outlet_id = o.id and s.business_date = o.day and s.closed_at is null),
      'closedAt', (select case when count(*) > 0 and count(*) filter (where s.closed_at is null) = 0
                               then max(s.closed_at) end
                   from public.shifts s where s.outlet_id = o.id and s.business_date = o.day),
      'salesPaise', (select coalesce(sum(b.total_paise), 0) from public.orders b
                     where b.outlet_id = o.id and b.business_date = o.day and b.status = 'paid'),
      'bills', (select count(*) from public.orders b
                where b.outlet_id = o.id and b.business_date = o.day and b.status = 'paid'),
      'lastBillAt', (select max(b.created_at) from public.orders b
                     where b.outlet_id = o.id and b.business_date = o.day and b.status = 'paid'),
      'running', (select count(*) from public.running_orders r
                  where r.outlet_id = o.id and r.status = 'open' and r.scheduled_for is null),
      'inKitchen', (select count(*) from public.kots k
                    where k.outlet_id = o.id and k.business_date = o.day and not k.cancelled
                      and k.kitchen_status in ('new', 'preparing')),
      'soldOut', (select count(*) from public.item_outlet_overrides v
                  where v.outlet_id = o.id and not v.is_available),
      'lockedAt', o.locked_at, 'lockedBy', o.locked_by_name, 'lockNote', o.lock_note,
      -- Drawers still open from an earlier day than the outlet's current one: never closed.
      'oldDrawers', coalesce((select jsonb_agg(jsonb_build_object('code', d.code, 'day', s.business_date)
                                               order by s.business_date)
                              from public.shifts s join public.devices d on d.id = s.device_id
                              where s.outlet_id = o.id and s.closed_at is null and s.business_date < o.day), '[]'),
      -- What its counters hold that the server refused, as they last reported (two days at most).
      'syncFailed', coalesce((select sum((d.sync_report ->> 'failed')::int) from public.devices d
                              where d.outlet_id = o.id and d.revoked_at is null
                                and d.sync_reported_at > now() - interval '2 days'), 0)
    ) order by o.name) from o), '[]'),
    'awaitingApproval', (select count(*) from public.stock_orders so
                         where so.org_id = p_org and so.status = 'open' and so.approved_at is null
                           and so.outlet_id in (select id from o))
  );
$$;
revoke execute on function public.outlet_status from public, anon;
grant execute on function public.outlet_status to authenticated;
