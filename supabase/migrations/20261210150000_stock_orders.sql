-- The central store, and stock orders: what an outlet needs, asked of the store or a vendor.
--
-- The store is a place that holds stock and never bills, so it is an outlet row marked is_store.
-- That keeps the stock ledger, transfers and access rules as they are. It can't have a counter
-- or a phone billing at it, and every list of outlets that sell leaves it out.

alter table public.outlets add column is_store boolean not null default false;
comment on column public.outlets.is_store is
  'The central store: holds stock, never bills. At most one per business, fixed when created.';
create unique index outlets_one_store_per_org on public.outlets (org_id) where is_store;

create function private.guard_store()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_store <> old.is_store then
    raise exception 'An outlet can''t become a store, or a store an outlet.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger outlets_guard_store before update on public.outlets
  for each row execute function private.guard_store();

create function private.no_billing_at_store()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.outlets o where o.id = new.outlet_id and o.is_store) then
    raise exception 'The central store doesn''t bill.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger devices_not_at_store before insert or update of outlet_id on public.devices
  for each row execute function private.no_billing_at_store();
revoke all on function private.guard_store, private.no_billing_at_store from public, anon, authenticated;

-- Lists of outlets that sell: the dashboard, reports, the daily summary, Google Sheets, the
-- loyalty card and Counter HQ. Only the condition changes, so each is patched in place; a
-- condition that isn't found stops the migration.
do $$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      ('public.sales_summary(uuid,date,uuid)',
       'where x.org_id = p_org and x.is_active', 'where x.org_id = p_org and x.is_active and not x.is_store'),
      ('public.sales_report(uuid,date,date,uuid)',
       'where o.org_id = p_org and (p_outlet', 'where o.org_id = p_org and not o.is_store and (p_outlet'),
      ('public.daily_summary(uuid,date)',
       'where x.org_id = p_org and x.is_active', 'where x.org_id = p_org and x.is_active and not x.is_store'),
      ('public.sheet_jobs(integer,uuid)',
       'where o.is_active', 'where o.is_active and not o.is_store'),
      ('public.loyalty_card(text)',
       'where o.org_id = v_org.id and o.is_active', 'where o.org_id = v_org.id and o.is_active and not o.is_store'),
      ('public.hq_list_cafes()',
       'where x.org_id = o.id and x.is_active', 'where x.org_id = o.id and x.is_active and not x.is_store'),
      ('public.hq_cafe(uuid)',
       'from public.outlets x where x.org_id = o.id', 'from public.outlets x where x.org_id = o.id and not x.is_store')
    ) as t (fn, old, new)
  loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if (length(v_def) - length(replace(v_def, r.old, ''))) / length(r.old) <> 1 then
      raise exception 'Expected "%" once in %', r.old, r.fn;
    end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Stock orders
-- ---------------------------------------------------------------------------------------------

create table public.stock_orders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs (id) on delete cascade,
  -- 1, 2, 3… in this business: what people say on the phone.
  number int not null check (number > 0),
  outlet_id uuid not null,
  -- Asked of the central store, or of a vendor.
  from_outlet_id uuid,
  vendor_id uuid,
  status text not null default 'open' check (status in ('open', 'done', 'cancelled')),
  note text check (length(note) between 1 and 200),
  placed_by uuid default auth.uid() references public.profiles (id),
  placed_by_name text not null,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  transfer_id uuid,
  purchase_id uuid,
  unique (id, org_id),
  unique (org_id, number),
  check ((from_outlet_id is null) <> (vendor_id is null)),
  check (from_outlet_id <> outlet_id),
  check ((status = 'open') = (closed_at is null)),
  foreign key (outlet_id, org_id) references public.outlets (id, org_id) on delete cascade,
  foreign key (from_outlet_id, org_id) references public.outlets (id, org_id) on delete cascade,
  foreign key (vendor_id, org_id) references public.vendors (id, org_id),
  foreign key (purchase_id, org_id) references public.purchases (id, org_id)
);
create index stock_orders_org_created_idx on public.stock_orders (org_id, created_at);
create index stock_orders_outlet_id_idx on public.stock_orders (outlet_id);
create index stock_orders_from_outlet_id_idx on public.stock_orders (from_outlet_id);

create table public.stock_order_lines (
  order_id uuid not null,
  org_id uuid not null,
  raw_material_id uuid not null,
  -- In the material's unit, like stock.
  qty numeric(14, 3) not null check (qty > 0),
  -- What actually came, once the order is done.
  got_qty numeric(14, 3) check (got_qty >= 0),
  primary key (order_id, raw_material_id),
  foreign key (order_id, org_id) references public.stock_orders (id, org_id) on delete cascade,
  foreign key (raw_material_id, org_id) references public.raw_materials (id, org_id) on delete cascade
);
create index stock_order_lines_org_id_idx on public.stock_order_lines (org_id);

revoke all on public.stock_orders, public.stock_order_lines from anon, authenticated;
grant select on public.stock_orders, public.stock_order_lines to authenticated;
alter table public.stock_orders enable row level security;
alter table public.stock_order_lines enable row level security;

-- Both ends see it. Written only by the functions below.
create policy "owners and managers read orders to and from their outlets" on public.stock_orders
  for select to authenticated
  using (private.has_org_role(org_id, '{owner,manager}')
         and (private.can_access_outlet(outlet_id) or private.can_access_outlet(from_outlet_id)));
create policy "lines are read with their order" on public.stock_order_lines
  for select to authenticated
  using (exists (select 1 from public.stock_orders s where s.id = order_id));

create trigger stock_orders_back_office_lock before insert or update or delete on public.stock_orders
  for each row execute function private.guard_back_office();

-- What each material at an outlet needs: stock, the warning level, how fast it goes (sold, wasted,
-- sent or used in batches, a day, over the last two weeks), what is already on order, and who it
-- was last bought from. The app works out how much to order from these.
create function public.stock_needs(p_outlet uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_outlet public.outlets := private.runs_outlet(p_outlet);
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'materialId', m.id, 'name', m.name, 'unit', m.unit, 'madeHere', m.batch_yield is not null,
             'qty', coalesce(s.qty, 0), 'lowStockAt', m.low_stock_at,
             'dailyUse', round(greatest(0, coalesce(s.used, 0)) / greatest(1, least(14, v_today - s.first_used + 1)), 3),
             'onOrder', coalesce(o.qty, 0), 'lastVendorId', v.vendor_id
           ) order by m.name)
    from public.raw_materials m
    left join lateral (
      select sum(t.qty) as qty,
             -sum(t.qty) filter (where t.going and t.business_date > v_today - 14) as used,
             min(t.business_date) filter (where t.going) as first_used
      from (
        select x.qty, x.business_date,
               x.kind in ('sale', 'void', 'wastage', 'transfer_out', 'production_out') as going
        from public.stock_movements x
        where x.outlet_id = v_outlet.id and x.raw_material_id = m.id
      ) t
    ) s on true
    left join lateral (
      select sum(l.qty) as qty
      from public.stock_order_lines l join public.stock_orders so on so.id = l.order_id
      where so.outlet_id = v_outlet.id and so.status = 'open' and l.raw_material_id = m.id
    ) o on true
    left join lateral (
      select p.vendor_id
      from public.stock_movements x join public.purchases p on p.id = x.purchase_id
      where x.org_id = v_outlet.org_id and x.raw_material_id = m.id and p.vendor_id is not null
      order by x.created_at desc limit 1
    ) v on true
    where m.org_id = v_outlet.org_id and m.is_active
  ), '[]'::jsonb);
end;
$$;

-- p: { outletId, fromOutletId? | vendorId?, note?, lines: [{ materialId, qty }] }
create function public.place_stock_order(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_outlet public.outlets := private.runs_outlet((p ->> 'outletId')::uuid);
  v_id uuid;
  v_number int;
begin
  if jsonb_array_length(coalesce(p -> 'lines', '[]')) = 0 then
    raise exception 'Add what to order.' using errcode = '22023';
  end if;
  if p ->> 'fromOutletId' is not null and not exists (
    select 1 from public.outlets o
    where o.id = (p ->> 'fromOutletId')::uuid and o.org_id = v_outlet.org_id and o.is_store and o.is_active
  ) then
    raise exception 'That isn''t your central store.' using errcode = '22023';
  end if;

  -- One at a time per business, so numbers have no gaps or repeats.
  perform pg_advisory_xact_lock(hashtextextended('stock_orders:' || v_outlet.org_id::text, 0));
  select coalesce(max(number), 0) + 1 into v_number from public.stock_orders where org_id = v_outlet.org_id;

  insert into public.stock_orders (org_id, number, outlet_id, from_outlet_id, vendor_id, note, placed_by_name)
  values (v_outlet.org_id, v_number, v_outlet.id, (p ->> 'fromOutletId')::uuid, (p ->> 'vendorId')::uuid,
          nullif(trim(coalesce(p ->> 'note', '')), ''),
          (select full_name from public.profiles where id = (select auth.uid())))
  returning id into v_id;
  insert into public.stock_order_lines (order_id, org_id, raw_material_id, qty)
  select v_id, v_outlet.org_id, (l ->> 'materialId')::uuid, sum((l ->> 'qty')::numeric)
  from jsonb_array_elements(p -> 'lines') l group by 2, 3;
  return jsonb_build_object('id', v_id, 'number', v_number);
end;
$$;

-- An open order, held until this transaction ends so it can't be closed twice.
create function private.open_stock_order(p_order uuid)
returns public.stock_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.stock_orders;
begin
  select * into v_order from public.stock_orders where id = p_order for update;
  if v_order.id is null then
    raise exception 'That order isn''t there.' using errcode = 'P0002';
  end if;
  if v_order.status <> 'open' then
    raise exception 'Order % is already closed.', v_order.number using errcode = '22023';
  end if;
  return v_order;
end;
$$;
revoke all on function private.open_stock_order from public, anon, authenticated;

-- The store sends an order: what it sends leaves the store and reaches the outlet, like a
-- transfer. p: { orderId, lines: [{ materialId, qty }] }; qty 0 (or left out) wasn't sent.
create function public.send_stock_order(p jsonb)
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
  set got_qty = coalesce((select sum((l ->> 'qty')::numeric) from jsonb_array_elements(p -> 'lines') l
                          where (l ->> 'materialId')::uuid = o.raw_material_id), 0)
  where o.order_id = v_order.id;
  if not exists (select 1 from public.stock_order_lines where order_id = v_order.id and got_qty > 0) then
    raise exception 'Enter what is being sent, or cancel the order.' using errcode = '22023';
  end if;

  insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise,
                                      transfer_id, reason)
  select v_order.org_id, e.outlet, m.id, e.kind, e.sign * o.got_qty, m.cost_paise_per_unit, v_transfer,
         'Order ' || v_order.number
  from public.stock_order_lines o
  join public.raw_materials m on m.id = o.raw_material_id,
       (values (v_from.id, 'transfer_out', -1), (v_order.outlet_id, 'transfer_in', 1)) as e (outlet, kind, sign)
  where o.order_id = v_order.id and o.got_qty > 0;

  update public.stock_orders set status = 'done', closed_at = now(), transfer_id = v_transfer
  where id = v_order.id;
end;
$$;

-- A vendor's order arrives: recorded as a purchase at the outlet that ordered it, and closed.
-- p: { orderId, purchase: the same as record_purchase (the outlet comes from the order) }
create function public.receive_stock_order(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.stock_orders := private.open_stock_order((p ->> 'orderId')::uuid);
  v_purchase uuid;
begin
  if v_order.vendor_id is null then
    raise exception 'This order is with the central store.' using errcode = '22023';
  end if;
  v_purchase := public.record_purchase((p -> 'purchase') || jsonb_build_object('outletId', v_order.outlet_id));
  update public.stock_order_lines o
  set got_qty = coalesce((select sum(x.qty) from public.stock_movements x
                          where x.purchase_id = v_purchase and x.raw_material_id = o.raw_material_id), 0)
  where o.order_id = v_order.id;
  update public.stock_orders set status = 'done', closed_at = now(), purchase_id = v_purchase
  where id = v_order.id;
  return v_purchase;
end;
$$;

-- Either end can call an open order off.
create function public.cancel_stock_order(p_order uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.stock_orders := private.open_stock_order(p_order);
begin
  if not private.has_org_role(v_order.org_id, '{owner,manager}')
     or not (private.can_access_outlet(v_order.outlet_id)
             or coalesce(private.can_access_outlet(v_order.from_outlet_id), false)) then
    raise exception 'You don''t run that outlet.' using errcode = '42501';
  end if;
  update public.stock_orders set status = 'cancelled', closed_at = now() where id = v_order.id;
end;
$$;

revoke all on function public.stock_needs, public.place_stock_order, public.send_stock_order,
  public.receive_stock_order, public.cancel_stock_order from public, anon;
grant execute on function public.stock_needs, public.place_stock_order, public.send_stock_order,
  public.receive_stock_order, public.cancel_stock_order to authenticated;
