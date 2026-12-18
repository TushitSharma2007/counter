-- Running the outlets from one page (CLAUDE.md §13, 18 Dec 2026): each outlet's status now, live
-- running orders and recent bills, items sold out, the closing checks of the last days, stock
-- orders waiting for the owner's approval, the activity log, and locking an outlet.

-- Locking an outlet: the owner stops billing there (a closure, a problem at the counter). The
-- counter hears it on its next check (counter_stock, every few minutes); bills made up to five
-- minutes after the lock still sync, so a bill already printed offline is never lost.
alter table public.outlets
  add column locked_at timestamptz,
  add column locked_by_name text,
  add column lock_note text check (char_length(lock_note) <= 200);

create function public.set_outlet_lock(p_outlet uuid, p_locked boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_outlet public.outlets;
  v_name text := (select full_name from public.profiles where id = (select auth.uid()));
begin
  select * into v_outlet from public.outlets where id = p_outlet;
  if v_outlet.id is null or not private.has_org_role(v_outlet.org_id, '{owner}') then
    raise exception 'Only the owner can lock an outlet.' using errcode = '42501';
  end if;
  update public.outlets
  set locked_at = case when p_locked then now() end,
      locked_by_name = case when p_locked then v_name end,
      lock_note = case when p_locked then nullif(trim(coalesce(p_note, '')), '') end
  where id = p_outlet;
  insert into public.audit_log (org_id, outlet_id, actor_membership_id, action, entity, entity_id, details)
  values (v_outlet.org_id, p_outlet,
          (select id from public.memberships m where m.org_id = v_outlet.org_id and m.user_id = (select auth.uid()) limit 1),
          case when p_locked then 'outlet.lock' else 'outlet.unlock' end, 'outlet', p_outlet,
          jsonb_build_object('note', nullif(trim(coalesce(p_note, '')), ''), 'by', v_name));
end;
$$;
revoke execute on function public.set_outlet_lock from public, anon;
grant execute on function public.set_outlet_lock to authenticated;

create function private.refuse_locked_bills()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_locked timestamptz;
begin
  select locked_at into v_locked from public.outlets where id = new.outlet_id;
  if v_locked is not null and new.created_at > v_locked + interval '5 minutes' then
    raise exception 'This outlet is locked by the owner. Bills can''t be made here until it is unlocked.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger orders_refuse_locked before insert on public.orders
  for each row execute function private.refuse_locked_bills();

-- The counter's regular check also says whether its outlet is locked.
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
select pg_temp.patch('public.counter_stock(uuid,uuid,text)',
  $$'runningLow', coalesce(($$,
  $$'lock', (select case when o.locked_at is null then null
                    else jsonb_build_object('at', o.locked_at, 'by', o.locked_by_name, 'note', o.lock_note) end
             from public.outlets o where o.id = p_outlet),
    'runningLow', coalesce(($$);

-- Purchase order approval: an order the owner places is approved at once; anyone else's waits
-- for the owner before the store can send it or a vendor's delivery can be taken in. Only orders
-- placed as requests (place_stock_order) wait; the store sending stock on its own is a dispatch.
alter table public.stock_orders
  add column approved_at timestamptz,
  add column approved_by_name text;
update public.stock_orders set approved_at = created_at, approved_by_name = placed_by_name;

create function private.approve_own_orders()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request boolean := coalesce(current_setting('counter.stock_request', true), '') = 'yes';
begin
  perform set_config('counter.stock_request', '', true);
  if new.approved_at is null and (not v_request or private.has_org_role(new.org_id, '{owner}')) then
    new.approved_at := now();
    new.approved_by_name := new.placed_by_name;
  end if;
  return new;
end;
$$;
create trigger stock_orders_owner_approves before insert on public.stock_orders
  for each row execute function private.approve_own_orders();

select pg_temp.patch('public.place_stock_order(jsonb)',
  $$perform pg_advisory_xact_lock(hashtextextended('stock_orders:' || v_outlet.org_id::text, 0));$$,
  $$perform pg_advisory_xact_lock(hashtextextended('stock_orders:' || v_outlet.org_id::text, 0));
  perform set_config('counter.stock_request', 'yes', true);$$);

create function private.refuse_unapproved_orders()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'open' and new.status in ('sent', 'done') and old.approved_at is null then
    raise exception 'Order % is waiting for the owner''s approval.', old.number using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger stock_orders_need_approval before update on public.stock_orders
  for each row execute function private.refuse_unapproved_orders();

create function public.approve_stock_order(p_order uuid, p_approve boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.stock_orders;
  v_name text := (select full_name from public.profiles where id = (select auth.uid()));
begin
  select * into v_order from public.stock_orders where id = p_order for update;
  if v_order.id is null or not private.has_org_role(v_order.org_id, '{owner}') then
    raise exception 'Only the owner approves stock orders.' using errcode = '42501';
  end if;
  if v_order.status <> 'open' or v_order.approved_at is not null then
    raise exception 'Order % isn''t waiting for approval.', v_order.number using errcode = '22023';
  end if;
  if p_approve then
    update public.stock_orders set approved_at = now(), approved_by_name = v_name where id = p_order;
  else
    update public.stock_orders
    set status = 'cancelled', closed_at = now(),
        note = concat_ws(E'\n', note, 'Not approved' || coalesce(': ' || nullif(trim(coalesce(p_reason, '')), ''), ''))
    where id = p_order;
  end if;
  insert into public.audit_log (org_id, outlet_id, actor_membership_id, action, entity, entity_id, details)
  values (v_order.org_id, v_order.outlet_id,
          (select id from public.memberships m where m.org_id = v_order.org_id and m.user_id = (select auth.uid()) limit 1),
          case when p_approve then 'stock_order.approve' else 'stock_order.reject' end, 'stock_order', p_order,
          jsonb_build_object('number', v_order.number, 'by', v_name,
                             'reason', nullif(trim(coalesce(p_reason, '')), '')));
end;
$$;
revoke execute on function public.approve_stock_order from public, anon;
grant execute on function public.approve_stock_order to authenticated;

-- Outlets an owner or manager may watch: every one for owners, their own for managers.
create function private.watched_outlets(p_org uuid)
returns setof public.outlets
language sql
stable
security definer
set search_path = ''
as $$
  select o.* from public.outlets o
  where o.org_id = p_org and o.is_active and not o.is_store
    and private.has_org_role(p_org, '{owner,manager}') and private.can_access_outlet(o.id)
  order by o.name;
$$;
revoke all on function private.watched_outlets from public, anon, authenticated;

-- Each outlet now: its business day (an open drawer's, else today's), when it opened and closed,
-- sales so far, running orders, tickets in the kitchen, items sold out and whether it is locked.
create function public.outlet_status(p_org uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with o as (
    select x.*, coalesce(
      (select max(s.business_date) from public.shifts s where s.outlet_id = x.id and s.closed_at is null),
      ((now() at time zone 'Asia/Kolkata') - make_interval(hours => g.day_close_hour))::date) as day
    from private.watched_outlets(p_org) x join public.orgs g on g.id = x.org_id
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
      'lockedAt', o.locked_at, 'lockedBy', o.locked_by_name, 'lockNote', o.lock_note
    ) order by o.name) from o), '[]'),
    'awaitingApproval', (select count(*) from public.stock_orders so
                         where so.org_id = p_org and so.status = 'open' and so.approved_at is null
                           and so.outlet_id in (select id from o))
  );
$$;
revoke execute on function public.outlet_status from public, anon;
grant execute on function public.outlet_status to authenticated;

-- Live orders: every running order (advance orders apart), newest first, and the latest bills.
create function public.live_orders(p_org uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with o as (select id, name from private.watched_outlets(p_org))
  select jsonb_build_object(
    'running', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'outletId', r.outlet_id, 'outletName', o.name, 'orderType', r.order_type,
        'table', r.table_label, 'customerName', r.customer_name, 'openedBy', r.opened_by_name,
        'openedAt', r.opened_at, 'scheduledFor', r.scheduled_for, 'channel', r.channel,
        'lines', coalesce(r.draft -> 'lines', '[]'),
        'kitchen', (select k.kitchen_status from public.kots k where k.order_id = r.id and not k.cancelled
                    order by case k.kitchen_status when 'new' then 0 when 'preparing' then 1
                                                   when 'ready' then 2 else 3 end limit 1)
      ) order by r.scheduled_for nulls first, r.opened_at desc)
      from public.running_orders r join o on o.id = r.outlet_id
      where r.status = 'open'), '[]'),
    'recent', coalesce((
      select jsonb_agg(t.j order by t.at desc) from (
        select jsonb_build_object(
          'id', b.id, 'outletName', o.name, 'billNumber', b.bill_number, 'totalPaise', b.total_paise,
          'status', b.status, 'orderType', b.order_type, 'channel', b.channel, 'billedBy', b.billed_by_name,
          'createdAt', b.created_at,
          'items', (select string_agg(i.qty::text || ' × ' || i.name, ', ' order by i.name)
                    from public.order_items i where i.order_id = b.id)) as j,
          b.created_at as at
        from public.orders b join o on o.id = b.outlet_id
        where b.org_id = p_org and b.created_at > now() - interval '2 days'
        order by b.created_at desc limit 20) t), '[]')
  );
$$;
revoke execute on function public.live_orders from public, anon;
grant execute on function public.live_orders to authenticated;

-- Closing checks for the last days: drawers closed (and cash short or over), cups counted at
-- closing, and stock counts, per outlet per business day.
create function public.closing_tracker(p_org uuid, p_days int default 7)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with o as (select id, name from private.watched_outlets(p_org)),
  g as (select ((now() at time zone 'Asia/Kolkata') - make_interval(hours => day_close_hour))::date as today
        from public.orgs where id = p_org),
  d as (select g.today - n as day from g, generate_series(0, least(greatest(p_days, 1), 31) - 1) n),
  cups as (select count(*) as n from public.raw_materials where org_id = p_org and is_cup and is_active)
  select coalesce(jsonb_agg(jsonb_build_object(
    'outletId', o.id, 'outletName', o.name, 'day', d.day,
    'drawers', (select count(*) from public.shifts s where s.outlet_id = o.id and s.business_date = d.day),
    'drawersClosed', (select count(*) from public.shifts s
                      where s.outlet_id = o.id and s.business_date = d.day and s.closed_at is not null),
    'lastClosedAt', (select max(s.closed_at) from public.shifts s where s.outlet_id = o.id and s.business_date = d.day),
    'cashDiffPaise', (select sum(s.counted_cash_paise - s.expected_cash_paise) from public.shifts s
                      where s.outlet_id = o.id and s.business_date = d.day and s.closed_at is not null),
    'cups', (select n from cups),
    'cupsCounted', (select count(distinct c.raw_material_id) from public.cup_counts c
                    where c.outlet_id = o.id and c.business_date = d.day and c.kind = 'closing'),
    'stockCounts', (select count(*) from public.stock_movements m
                    where m.outlet_id = o.id and m.business_date = d.day and m.kind = 'count')
  ) order by d.day desc, o.name), '[]')
  from o cross join d;
$$;
revoke execute on function public.closing_tracker from public, anon;
grant execute on function public.closing_tracker to authenticated;

-- The activity log: who did what, newest first. Owners see all; managers their outlets.
-- Drawers opened and closed come from shifts; everything else from the audit log.
create function public.activity_log(p_org uuid, p_before timestamptz default null, p_limit int default 60)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with o as (select id, name from private.watched_outlets(p_org)),
  ev as (
    select a.created_at as at, a.outlet_id, a.action, a.details,
           coalesce(p.full_name, a.details ->> 'by', a.details ->> 'approverName') as who
    from public.audit_log a
    left join public.memberships m on m.id = a.actor_membership_id
    left join public.profiles p on p.id = m.user_id
    where a.org_id = p_org
      and (a.outlet_id in (select id from o) or (a.outlet_id is null and private.has_org_role(p_org, '{owner}')))
    union all
    select s.opened_at, s.outlet_id, 'drawer.open', jsonb_build_object('cashPaise', s.opening_cash_paise), s.opened_by_name
    from public.shifts s where s.org_id = p_org and s.outlet_id in (select id from o)
    union all
    select s.closed_at, s.outlet_id, 'drawer.close',
           jsonb_build_object('diffPaise', s.counted_cash_paise - s.expected_cash_paise), s.closed_by_name
    from public.shifts s where s.org_id = p_org and s.outlet_id in (select id from o) and s.closed_at is not null
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'at', e.at, 'outletName', (select name from o where o.id = e.outlet_id), 'action', e.action,
    'details', e.details, 'who', e.who) order by e.at desc), '[]')
  from (select * from ev where p_before is null or ev.at < p_before
        order by ev.at desc limit least(greatest(p_limit, 1), 200)) e;
$$;
revoke execute on function public.activity_log from public, anon;
grant execute on function public.activity_log to authenticated;

create index if not exists running_orders_outlet_open_idx on public.running_orders (outlet_id) where status = 'open';
create index if not exists audit_log_org_created_idx on public.audit_log (org_id, created_at desc);
