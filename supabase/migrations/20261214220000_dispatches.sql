-- Dispatches from the central store wait "on the way" until the outlet accepts them on the
-- counter. Sending takes the stock out of the store at once; accepting puts what arrived into the
-- outlet. Staff can correct the quantities: anything short is written off at the store (wastage,
-- "Short at <outlet>"), anything extra also leaves the store. A plain move from the store to an
-- outlet is a dispatch too.
--
-- And a running-low alert: an outlet with less than 30% left of what the store last sent it of a
-- material. Both the counter and the store see it; the next dispatch clears it.

alter table public.stock_orders drop constraint stock_orders_status_check;
alter table public.stock_orders add constraint stock_orders_status_check
  check (status in ('open', 'sent', 'done', 'cancelled'));
alter table public.stock_orders drop constraint stock_orders_check2;
alter table public.stock_orders add constraint stock_orders_closed_check
  check ((status in ('open', 'sent')) = (closed_at is null));
alter table public.stock_orders
  add column sent_at timestamptz,
  add column accepted_by_name text check (length(accepted_by_name) between 1 and 120);
alter table public.stock_order_lines
  add column sent_qty numeric(14, 3) check (sent_qty >= 0);
comment on column public.stock_order_lines.sent_qty is
  'What the store sent. got_qty is what the outlet accepted; the difference was short (or extra).';
-- A dispatch without an order asked for nothing: its lines ask for what was sent.
create index stock_orders_sent_idx on public.stock_orders (outlet_id) where status = 'sent';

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

-- What is on the way counts as on order.
select pg_temp.patch('public.stock_needs(uuid)',
  $$      select sum(l.qty) as qty
      from public.stock_order_lines l join public.stock_orders so on so.id = l.order_id
      where so.outlet_id = v_outlet.id and so.status = 'open' and l.raw_material_id = m.id$$,
  $$      select sum(case when so.status = 'sent' then l.sent_qty else l.qty end) as qty
      from public.stock_order_lines l join public.stock_orders so on so.id = l.order_id
      where so.outlet_id = v_outlet.id and so.status in ('open', 'sent') and l.raw_material_id = m.id$$);

-- The store sends: the stock leaves the store now and waits for the outlet.
create or replace function public.send_stock_order(p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.stock_orders := private.open_stock_order((p ->> 'orderId')::uuid);
  v_from public.outlets;
  v_transfer uuid := gen_random_uuid();
begin
  if v_order.from_outlet_id is null then
    raise exception 'This order is with a vendor.' using errcode = '22023';
  end if;
  v_from := private.runs_outlet(v_order.from_outlet_id);
  if exists (select 1 from jsonb_array_elements(coalesce(p -> 'lines', '[]')) l where (l ->> 'qty')::numeric < 0) then
    raise exception 'Quantities must be positive.' using errcode = '22023';
  end if;

  update public.stock_order_lines o
  set sent_qty = coalesce((select sum((l ->> 'qty')::numeric) from jsonb_array_elements(p -> 'lines') l
                           where (l ->> 'materialId')::uuid = o.raw_material_id), 0)
  where o.order_id = v_order.id;
  if not exists (select 1 from public.stock_order_lines where order_id = v_order.id and sent_qty > 0) then
    raise exception 'Enter what is being sent, or cancel the order.' using errcode = '22023';
  end if;

  insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise,
                                      transfer_id, reason)
  select v_order.org_id, v_from.id, m.id, 'transfer_out', -o.sent_qty, m.cost_paise_per_unit, v_transfer,
         'Order ' || v_order.number
  from public.stock_order_lines o join public.raw_materials m on m.id = o.raw_material_id
  where o.order_id = v_order.id and o.sent_qty > 0;

  update public.stock_orders set status = 'sent', sent_at = now(), transfer_id = v_transfer
  where id = v_order.id;
end;
$$;

-- A move from the store to an outlet is a dispatch: a sent order the outlet accepts. Whoever runs
-- the store can send to any outlet of the business; other moves still need both ends.
create or replace function public.transfer_stock(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from public.outlets := private.runs_outlet((p ->> 'fromOutletId')::uuid);
  v_to public.outlets;
  v_id uuid := gen_random_uuid();
  v_line jsonb;
begin
  select * into v_to from public.outlets where id = (p ->> 'toOutletId')::uuid and is_active;
  if v_to.id is null or v_from.id = v_to.id or v_from.org_id <> v_to.org_id then
    raise exception 'Pick two different outlets.' using errcode = '22023';
  end if;
  if v_from.is_store and not v_to.is_store then
    return private.dispatch(v_from, v_to, p);
  end if;
  v_to := private.runs_outlet(v_to.id);
  for v_line in select * from jsonb_array_elements(coalesce(p -> 'lines', '[]')) loop
    if (v_line ->> 'qty')::numeric <= 0 then
      raise exception 'Quantities must be positive.' using errcode = '22023';
    end if;
    insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise,
                                        transfer_id, reason)
    select v_from.org_id, o.outlet, m.id, o.kind, o.sign * (v_line ->> 'qty')::numeric,
           m.cost_paise_per_unit, v_id,
           nullif(trim(coalesce(p ->> 'note', '')), '')
    from public.raw_materials m,
         (values (v_from.id, 'transfer_out', -1), (v_to.id, 'transfer_in', 1)) as o (outlet, kind, sign)
    where m.id = (v_line ->> 'materialId')::uuid and m.org_id = v_from.org_id;
  end loop;
  return v_id;
end;
$$;

create function private.dispatch(p_from public.outlets, p_to public.outlets, p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_number int;
begin
  if exists (select 1 from jsonb_array_elements(coalesce(p -> 'lines', '[]')) l where (l ->> 'qty')::numeric <= 0)
     or jsonb_array_length(coalesce(p -> 'lines', '[]')) = 0 then
    raise exception 'Quantities must be positive.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('stock_orders:' || p_from.org_id::text, 0));
  select coalesce(max(number), 0) + 1 into v_number from public.stock_orders where org_id = p_from.org_id;
  insert into public.stock_orders (org_id, number, outlet_id, from_outlet_id, note, placed_by_name)
  values (p_from.org_id, v_number, p_to.id, p_from.id, nullif(trim(coalesce(p ->> 'note', '')), ''),
          coalesce((select full_name from public.profiles where id = (select auth.uid())), 'Central store'))
  returning id into v_id;
  insert into public.stock_order_lines (order_id, org_id, raw_material_id, qty)
  select v_id, p_from.org_id, m.id, sum((l ->> 'qty')::numeric)
  from jsonb_array_elements(p -> 'lines') l
  join public.raw_materials m on m.id = (l ->> 'materialId')::uuid and m.org_id = p_from.org_id
  group by m.id;
  perform public.send_stock_order(jsonb_build_object('orderId', v_id, 'lines', p -> 'lines'));
  return (select transfer_id from public.stock_orders where id = v_id);
end;
$$;
revoke all on function private.dispatch from public, anon, authenticated;

-- The outlet accepts a dispatch, on the counter (device key) or signed in.
-- p: { orderId, lines: [{ materialId, qty }], by: { name } }; a line left out arrived as sent.
create function public.accept_stock_order(p jsonb, p_device uuid default null, p_secret text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.stock_orders;
  v_outlet public.outlets;
  v_by text := left(nullif(trim(coalesce(p -> 'by' ->> 'name', '')), ''), 120);
begin
  select * into v_order from public.stock_orders where id = (p ->> 'orderId')::uuid for update;
  if v_order.id is null then
    raise exception 'That dispatch isn''t there.' using errcode = 'P0002';
  end if;
  perform private.check_outlet_access(v_order.outlet_id, p_device, p_secret);
  if v_order.status <> 'sent' then
    raise exception 'Order % is not on the way.', v_order.number using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p -> 'lines', '[]')) l
             where (l ->> 'qty')::numeric < 0 or (l ->> 'qty')::numeric > 10000000) then
    raise exception 'Quantities must be positive.' using errcode = '22023';
  end if;
  select * into v_outlet from public.outlets where id = v_order.outlet_id;
  if v_by is null then
    v_by := coalesce((select full_name from public.profiles where id = (select auth.uid())), 'Counter');
  end if;

  update public.stock_order_lines o
  set got_qty = coalesce((select sum((l ->> 'qty')::numeric) from jsonb_array_elements(p -> 'lines') l
                          where (l ->> 'materialId')::uuid = o.raw_material_id), o.sent_qty)
  where o.order_id = v_order.id and o.sent_qty is not null;

  -- In at the outlet, at what it cost when it left the store.
  insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise,
                                      transfer_id, reason)
  select v_order.org_id, v_order.outlet_id, o.raw_material_id, 'transfer_in', o.got_qty,
         coalesce((select max(s.unit_cost_paise) from public.stock_movements s
                   where s.transfer_id = v_order.transfer_id and s.raw_material_id = o.raw_material_id),
                  m.cost_paise_per_unit),
         v_order.transfer_id, 'Order ' || v_order.number
  from public.stock_order_lines o join public.raw_materials m on m.id = o.raw_material_id
  where o.order_id = v_order.id and o.got_qty > 0;

  -- Short: it left the store and never came, so it is the store's loss. Extra: it left too.
  insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise,
                                      transfer_id, reason)
  select v_order.org_id, v_order.from_outlet_id, o.raw_material_id, x.kind, x.qty, m.cost_paise_per_unit,
         v_order.transfer_id, x.reason
  from public.stock_order_lines o join public.raw_materials m on m.id = o.raw_material_id
  cross join lateral (values
    ('transfer_in', o.sent_qty - o.got_qty, null::text),
    ('wastage', o.got_qty - o.sent_qty, 'Short at ' || v_outlet.name || ', order ' || v_order.number)
  ) as x (kind, qty, reason)
  where o.order_id = v_order.id and o.got_qty < o.sent_qty;
  insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise,
                                      transfer_id, reason)
  select v_order.org_id, v_order.from_outlet_id, o.raw_material_id, 'transfer_out', o.sent_qty - o.got_qty,
         m.cost_paise_per_unit, v_order.transfer_id,
         'More came at ' || v_outlet.name || ', order ' || v_order.number
  from public.stock_order_lines o join public.raw_materials m on m.id = o.raw_material_id
  where o.order_id = v_order.id and o.got_qty > o.sent_qty;

  update public.stock_orders set status = 'done', closed_at = now(), accepted_by_name = v_by
  where id = v_order.id;
end;
$$;

-- What the store last sent an outlet of each material, and how much of it is left there.
create function private.running_low(p_org uuid, p_outlet uuid)
returns table (outlet_id uuid, outlet_name text, material_id uuid, name text, unit text,
               sent_qty numeric, sent_at timestamptz, left_qty numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select x.outlet_id, x.outlet_name, x.material_id, x.name, x.unit, x.got, x.at, x.left_qty
  from (
    select distinct on (so.outlet_id, l.raw_material_id)
           so.outlet_id, o.name as outlet_name, l.raw_material_id as material_id, m.name, m.unit,
           l.got_qty as got, so.closed_at as at,
           coalesce((select sum(s.qty) from public.stock_movements s
                     where s.outlet_id = so.outlet_id and s.raw_material_id = l.raw_material_id), 0) as left_qty
    from public.stock_orders so
    join public.stock_order_lines l on l.order_id = so.id
    join public.outlets o on o.id = so.outlet_id
    join public.raw_materials m on m.id = l.raw_material_id and m.is_active
    where so.org_id = p_org and so.status = 'done' and so.from_outlet_id is not null and l.got_qty > 0
      and (p_outlet is null or so.outlet_id = p_outlet) and o.is_active
    order by so.outlet_id, l.raw_material_id, so.closed_at desc
  ) x
  where x.left_qty < 0.3 * x.got
  order by x.outlet_name, x.name;
$$;
revoke all on function private.running_low from public, anon, authenticated;

-- The counter: dispatches on the way here, and what is running low.
create function public.counter_stock(p_outlet uuid, p_device uuid default null, p_secret text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  perform private.check_outlet_access(p_outlet, p_device, p_secret);
  select org_id into v_org from public.outlets where id = p_outlet;
  return jsonb_build_object(
    'incoming', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', so.id, 'number', so.number, 'sentAt', so.sent_at, 'note', so.note,
        'lines', (select jsonb_agg(jsonb_build_object('materialId', m.id, 'name', m.name, 'unit', m.unit,
                                                      'qty', l.sent_qty) order by m.name)
                  from public.stock_order_lines l join public.raw_materials m on m.id = l.raw_material_id
                  where l.order_id = so.id and l.sent_qty > 0))
        order by so.sent_at)
      from public.stock_orders so where so.outlet_id = p_outlet and so.status = 'sent'), '[]'),
    'runningLow', coalesce((
      select jsonb_agg(jsonb_build_object('materialId', r.material_id, 'name', r.name, 'unit', r.unit,
                                          'sentQty', r.sent_qty, 'sentAt', r.sent_at, 'leftQty', r.left_qty))
      from private.running_low(v_org, p_outlet) r), '[]'));
end;
$$;

-- The store (and the owner): every outlet running low on what the store sends.
create function public.store_running_low(p_store uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_store public.outlets;
begin
  select * into v_store from public.outlets where id = p_store and is_store;
  if v_store.id is null or not private.can_access_outlet(p_store)
     or not private.has_org_role(v_store.org_id, '{owner,manager}') then
    raise exception 'You don''t run the central store.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('outletId', r.outlet_id, 'outletName', r.outlet_name,
                                        'materialId', r.material_id, 'name', r.name, 'unit', r.unit,
                                        'sentQty', r.sent_qty, 'sentAt', r.sent_at, 'leftQty', r.left_qty))
    from private.running_low(v_store.org_id, null) r), '[]');
end;
$$;

revoke all on function public.accept_stock_order, public.counter_stock, public.store_running_low from public;
grant execute on function public.accept_stock_order, public.counter_stock to anon, authenticated;
grant execute on function public.store_running_low to authenticated;
