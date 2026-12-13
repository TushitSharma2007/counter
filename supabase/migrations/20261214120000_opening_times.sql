-- Opening on time (14 Dec 2026): each outlet has a set time to open and to close. The day opens
-- when the first drawer of the business day is opened (staff sign in and start the day), and
-- closes when its last drawer is closed. Minutes late at opening, and minutes early or late at
-- closing, show in the log book, the outlet's sheet (Timings tab) and the daily summary.
-- Drawer times come from the device, so a day opened offline still counts when it was opened.

alter table public.outlets
  add column opens_at time,
  add column closes_at time;
comment on column public.outlets.opens_at is
  'When the outlet should open (IST). Null: no set time, nothing is measured.';
comment on column public.outlets.closes_at is
  'When the outlet should close (IST); before the day-close hour means after midnight.';

-- A clock time on a business day, as a moment. A time before the day-close hour belongs to the
-- night after (a 1 am close on the 14th is 1 am on the 15th).
create or replace function private.business_clock(p_day date, p_time time, p_day_close smallint)
returns timestamptz
language sql immutable
set search_path = ''
as $$
  select ((p_day + p_time)
    + case when extract(hour from p_time) < p_day_close then interval '1 day' else interval '0' end)
    at time zone 'Asia/Kolkata';
$$;

-- One row per business day with a drawer at the outlet, oldest first.
create or replace function private.outlet_timings(p_outlet uuid, p_from date, p_to date)
returns jsonb
language sql stable
set search_path = ''
as $$
  with o as (
    select x.id, x.opens_at, x.closes_at, g.day_close_hour
    from public.outlets x join public.orgs g on g.id = x.org_id
    where x.id = p_outlet
  ),
  days as (
    select s.business_date as day,
      min(s.opened_at) as opened_at,
      (array_agg(s.opened_by_name order by s.opened_at))[1] as opened_by,
      count(*) filter (where s.closed_at is null) as still_open,
      max(s.closed_at) as closed_at,
      (array_agg(s.closed_by_name order by s.closed_at desc nulls last))[1] as closed_by
    from public.shifts s
    where s.outlet_id = p_outlet and s.business_date between p_from and p_to
    group by s.business_date
  ),
  t as (
    select d.*,
      case when o.opens_at is not null
        then private.business_clock(d.day, o.opens_at, o.day_close_hour) end as should_open,
      case when o.closes_at is not null
        then private.business_clock(d.day, o.closes_at, o.day_close_hour) end as should_close
    from days d cross join o
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'day', t.day,
      'shouldOpenAt', t.should_open,
      'openedAt', t.opened_at,
      'openedBy', t.opened_by,
      'lateMinutes', case when t.should_open is not null
        then greatest(0, floor(extract(epoch from t.opened_at - t.should_open) / 60))::int end,
      'shouldCloseAt', t.should_close,
      'closedAt', case when t.still_open = 0 then t.closed_at end,
      'closedBy', case when t.still_open = 0 then t.closed_by end,
      'closeMinutes', case when t.still_open = 0 and t.should_close is not null
        then trunc(extract(epoch from t.closed_at - t.should_close) / 60)::int end
    ) order by t.day), '[]'::jsonb)
  from t;
$$;
comment on function private.outlet_timings(uuid, date, date) is
  'lateMinutes: 0 when on time or early. closeMinutes: negative closed early, positive late.';

-- For the log book: anyone who reads the outlet's drawers reads its timings.
create or replace function public.outlet_timings(p_outlet uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not private.can_access_outlet(p_outlet) then
    raise exception 'Not your outlet' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 92 then
    raise exception 'Pick up to three months' using errcode = '22023';
  end if;
  return private.outlet_timings(p_outlet, p_from, p_to);
end;
$$;
revoke execute on function public.outlet_timings(uuid, date, date) from public, anon;
grant execute on function public.outlet_timings(uuid, date, date) to authenticated;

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

-- The outlet's sheet gets a Timings tab.
select pg_temp.patch('public.outlet_sheet_export(uuid)',
  $$'orgName', v_org.name,$$,
  $$'orgName', v_org.name,
    'timings', private.outlet_timings(p_outlet, v_from, v_to),$$);

-- The daily summary says which outlets opened late or closed early.
select pg_temp.patch('public.daily_summary(uuid,date)',
  $$      'rewards', ($$,
  $$      'timings', coalesce((
        select jsonb_agg(t.row || jsonb_build_object('outletName', x.name) order by x.name)
        from public.outlets x
        cross join lateral jsonb_array_elements(private.outlet_timings(x.id, p_day, p_day)) t(row)
        where x.org_id = p_org and not x.is_store
          and (x.opens_at is not null or x.closes_at is not null)), '[]'::jsonb),
      'rewards', ($$);
