-- Inventory (CLAUDE.md §5 item 7): raw materials, recipes, stock that moves by itself when bills
-- sync, purchases from vendors, wastage, stock counts and transfers between outlets.
--
-- Stock is never stored, only added up: every change is a row in stock_movements (a ledger), so
-- it can always be traced. Sales take stock out when a bill reaches the server (offline bills
-- when they sync); a void puts it back. Each movement keeps the material's cost at that moment,
-- which gives profit and loss its cost of items sold.
--
-- Who: owners set up materials and recipes (like the menu); owners and managers record purchases,
-- wastage, counts and transfers at outlets they run; cashiers don't see inventory.

alter table public.modifiers add constraint modifiers_id_org_key unique (id, org_id);

create table public.vendors (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  phone text check (length(phone) <= 20),
  gstin text check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  note text check (length(note) <= 200),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, org_id),
  unique (org_id, name)
);
create index vendors_org_id_idx on public.vendors (org_id);

create table public.raw_materials (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  -- Stock is counted in grams, millilitres or pieces.
  unit text not null check (unit in ('g', 'ml', 'pc')),
  -- Latest purchase price, in paise per unit (₹1,200 a kilo of beans = 120 paise a gram).
  cost_paise_per_unit numeric(14, 4) not null default 0 check (cost_paise_per_unit >= 0),
  -- Warn when an outlet has this much or less.
  low_stock_at numeric(14, 3) not null default 0 check (low_stock_at >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, org_id),
  unique (org_id, name)
);
create index raw_materials_org_id_idx on public.raw_materials (org_id);

-- What one of an item uses. Lines for a size replace the item's own lines for that size; lines
-- for an add-on are used on top whenever it is chosen.
create table public.recipe_lines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  item_id uuid,
  variant_id uuid,
  modifier_id uuid,
  raw_material_id uuid not null,
  qty numeric(14, 3) not null check (qty > 0),
  created_at timestamptz not null default now(),
  check ((item_id is null) <> (modifier_id is null)),
  check (variant_id is null or item_id is not null),
  foreign key (item_id, org_id) references public.items (id, org_id) on delete cascade,
  foreign key (variant_id, org_id) references public.item_variants (id, org_id) on delete cascade,
  foreign key (modifier_id, org_id) references public.modifiers (id, org_id) on delete cascade,
  foreign key (raw_material_id, org_id) references public.raw_materials (id, org_id) on delete cascade
);
create unique index recipe_lines_one_per_material
  on public.recipe_lines (coalesce(item_id, modifier_id), coalesce(variant_id, '00000000-0000-0000-0000-000000000000'), raw_material_id);
create index recipe_lines_org_id_idx on public.recipe_lines (org_id);
create index recipe_lines_item_idx on public.recipe_lines (item_id);
create index recipe_lines_modifier_idx on public.recipe_lines (modifier_id);

create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  outlet_id uuid not null,
  vendor_id uuid,
  invoice_ref text check (length(invoice_ref) <= 40),
  purchased_on date not null,
  total_paise bigint not null check (total_paise >= 0),
  note text check (length(note) <= 200),
  created_by uuid default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (id, org_id),
  foreign key (outlet_id, org_id) references public.outlets (id, org_id),
  foreign key (vendor_id, org_id) references public.vendors (id, org_id)
);
create index purchases_org_id_idx on public.purchases (org_id);
create index purchases_outlet_day_idx on public.purchases (outlet_id, purchased_on);
create index purchases_created_at_idx on public.purchases (created_at);

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  outlet_id uuid not null,
  raw_material_id uuid not null,
  kind text not null check (kind in ('opening', 'purchase', 'sale', 'void', 'wastage', 'count', 'transfer_in', 'transfer_out')),
  -- In the material's unit; positive in, negative out.
  qty numeric(14, 3) not null check (qty <> 0),
  unit_cost_paise numeric(14, 4) not null default 0,
  order_id uuid,
  purchase_id uuid,
  transfer_id uuid,
  reason text check (length(reason) <= 120),
  created_by uuid default auth.uid(),
  business_date date not null default (now() at time zone 'Asia/Kolkata')::date,
  created_at timestamptz not null default now(),
  foreign key (outlet_id, org_id) references public.outlets (id, org_id),
  foreign key (raw_material_id, org_id) references public.raw_materials (id, org_id) on delete cascade,
  foreign key (purchase_id, org_id) references public.purchases (id, org_id) on delete cascade
);
create index stock_movements_org_id_idx on public.stock_movements (org_id);
create index stock_movements_outlet_material_idx on public.stock_movements (outlet_id, raw_material_id);
create index stock_movements_order_id_idx on public.stock_movements (order_id) where order_id is not null;
create index stock_movements_created_at_idx on public.stock_movements (created_at);
create index stock_movements_org_day_idx on public.stock_movements (org_id, business_date);

-- ---------------------------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------------------------

revoke all on public.vendors, public.raw_materials, public.recipe_lines, public.purchases,
  public.stock_movements from anon;
revoke insert, update, delete on public.purchases, public.stock_movements from authenticated;
revoke delete on public.vendors, public.raw_materials from authenticated;
alter table public.vendors enable row level security;
alter table public.raw_materials enable row level security;
alter table public.recipe_lines enable row level security;
alter table public.purchases enable row level security;
alter table public.stock_movements enable row level security;

create policy "owners and managers read vendors" on public.vendors
  for select to authenticated using (private.has_org_role(org_id, '{owner,manager}'));
create policy "owners and managers add vendors" on public.vendors
  for insert to authenticated with check (private.has_org_role(org_id, '{owner,manager}'));
create policy "owners and managers edit vendors" on public.vendors
  for update to authenticated using (private.has_org_role(org_id, '{owner,manager}'))
  with check (private.has_org_role(org_id, '{owner,manager}'));

create policy "owners and managers read materials" on public.raw_materials
  for select to authenticated using (private.has_org_role(org_id, '{owner,manager}'));
create policy "owners add materials" on public.raw_materials
  for insert to authenticated with check (private.has_org_role(org_id, '{owner}'));
create policy "owners edit materials" on public.raw_materials
  for update to authenticated using (private.has_org_role(org_id, '{owner}'))
  with check (private.has_org_role(org_id, '{owner}'));

create policy "owners and managers read recipes" on public.recipe_lines
  for select to authenticated using (private.has_org_role(org_id, '{owner,manager}'));
create policy "owners add recipe lines" on public.recipe_lines
  for insert to authenticated with check (private.has_org_role(org_id, '{owner}'));
create policy "owners edit recipe lines" on public.recipe_lines
  for update to authenticated using (private.has_org_role(org_id, '{owner}'))
  with check (private.has_org_role(org_id, '{owner}'));
create policy "owners remove recipe lines" on public.recipe_lines
  for delete to authenticated using (private.has_org_role(org_id, '{owner}'));

create policy "owners and managers read purchases at their outlets" on public.purchases
  for select to authenticated
  using (private.has_org_role(org_id, '{owner,manager}') and private.can_access_outlet(outlet_id));
create policy "owners and managers read stock at their outlets" on public.stock_movements
  for select to authenticated
  using (private.has_org_role(org_id, '{owner,manager}') and private.can_access_outlet(outlet_id));

-- The caller is an owner, or a manager at this outlet.
create function private.runs_outlet(p_outlet uuid)
returns public.outlets
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_outlet public.outlets;
begin
  select * into v_outlet from public.outlets where id = p_outlet and is_active;
  if v_outlet.id is null
     or not private.has_org_role(v_outlet.org_id, '{owner,manager}')
     or not private.can_access_outlet(p_outlet) then
    raise exception 'You don''t run that outlet.' using errcode = '42501';
  end if;
  return v_outlet;
end;
$$;
revoke all on function private.runs_outlet from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Sales take stock out; voids put it back.
-- ---------------------------------------------------------------------------------------------

create function private.stock_for_sale()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_variant uuid;
  v_day date;
begin
  if new.item_id is null then
    return new;
  end if;
  select business_date into v_day from public.orders where id = new.order_id;
  select id into v_variant from public.item_variants
  where item_id = new.item_id and name = new.variant_name;

  insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise,
                                      order_id, created_by, business_date)
  select new.org_id, new.outlet_id, r.raw_material_id, 'sale', -sum(r.qty) * new.qty,
         m.cost_paise_per_unit, new.order_id, null, v_day
  from (
    -- The size's own recipe when it has one, otherwise the item's.
    select raw_material_id, qty from public.recipe_lines
    where item_id = new.item_id
      and (case when v_variant is not null and exists (
                  select 1 from public.recipe_lines where item_id = new.item_id and variant_id = v_variant)
                then variant_id = v_variant else variant_id is null end)
    union all
    -- Add-ons chosen on this line.
    select rl.raw_material_id, rl.qty from public.recipe_lines rl
    where rl.modifier_id in (
      select (m ->> 'id')::uuid from jsonb_array_elements(coalesce(new.modifiers, '[]')) m
      where (m ->> 'id') ~ '^[0-9a-f-]{36}$'
    )
  ) r
  join public.raw_materials m on m.id = r.raw_material_id
  group by r.raw_material_id, m.cost_paise_per_unit;
  return new;
end;
$$;

create trigger order_items_take_stock after insert on public.order_items
  for each row execute function private.stock_for_sale();

create function private.stock_back_on_void()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'void' and old.status = 'paid' then
    insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise,
                                        order_id, reason, created_by, business_date)
    select org_id, outlet_id, raw_material_id, 'void', -qty, unit_cost_paise, order_id,
           'Bill ' || new.bill_number || ' voided', null, new.business_date
    from public.stock_movements
    where order_id = new.id and kind = 'sale';
  end if;
  return new;
end;
$$;

create trigger orders_stock_back_on_void after update of status on public.orders
  for each row execute function private.stock_back_on_void();

revoke all on function private.stock_for_sale, private.stock_back_on_void from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Purchases, wastage, counts and transfers (one transaction each).
-- ---------------------------------------------------------------------------------------------

-- p: { outletId, vendorId?, invoiceRef?, purchasedOn, note?, lines: [{ materialId, qty, totalPaise }] }
create function public.record_purchase(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_outlet public.outlets := private.runs_outlet((p ->> 'outletId')::uuid);
  v_id uuid;
  v_line jsonb;
  v_total bigint := 0;
  v_unit numeric;
begin
  if jsonb_array_length(coalesce(p -> 'lines', '[]')) = 0 then
    raise exception 'Add what was bought.' using errcode = '22023';
  end if;
  for v_line in select * from jsonb_array_elements(p -> 'lines') loop
    if (v_line ->> 'qty')::numeric <= 0 or (v_line ->> 'totalPaise')::bigint < 0 then
      raise exception 'Quantities and amounts must be positive.' using errcode = '22023';
    end if;
    v_total := v_total + (v_line ->> 'totalPaise')::bigint;
  end loop;

  insert into public.purchases (org_id, outlet_id, vendor_id, invoice_ref, purchased_on, total_paise, note)
  values (v_outlet.org_id, v_outlet.id, (p ->> 'vendorId')::uuid,
          nullif(trim(coalesce(p ->> 'invoiceRef', '')), ''), (p ->> 'purchasedOn')::date, v_total,
          nullif(trim(coalesce(p ->> 'note', '')), ''))
  returning id into v_id;

  for v_line in select * from jsonb_array_elements(p -> 'lines') loop
    v_unit := (v_line ->> 'totalPaise')::numeric / (v_line ->> 'qty')::numeric;
    insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise,
                                        purchase_id, business_date)
    values (v_outlet.org_id, v_outlet.id, (v_line ->> 'materialId')::uuid, 'purchase',
            (v_line ->> 'qty')::numeric, v_unit, v_id, (p ->> 'purchasedOn')::date);
    -- The latest price is what stock costs from now on.
    update public.raw_materials set cost_paise_per_unit = round(v_unit, 4)
    where id = (v_line ->> 'materialId')::uuid and org_id = v_outlet.org_id;
  end loop;
  return v_id;
end;
$$;

-- p: { outletId, kind: 'wastage'|'count'|'opening', reason?, lines: [{ materialId, qty }] }
-- wastage: qty thrown away. count / opening: qty actually there (the difference is recorded).
create function public.record_stock(p jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_outlet public.outlets := private.runs_outlet((p ->> 'outletId')::uuid);
  v_kind text := p ->> 'kind';
  v_line jsonb;
  v_now numeric;
  v_change numeric;
  v_count int := 0;
begin
  if v_kind not in ('wastage', 'count', 'opening') then
    raise exception 'Unknown stock change.' using errcode = '22023';
  end if;
  if v_kind = 'wastage' and length(trim(coalesce(p ->> 'reason', ''))) = 0 then
    raise exception 'Say why it was thrown away.' using errcode = '22023';
  end if;
  for v_line in select * from jsonb_array_elements(coalesce(p -> 'lines', '[]')) loop
    if (v_line ->> 'qty')::numeric < 0 then
      raise exception 'Quantities can''t be negative.' using errcode = '22023';
    end if;
    if v_kind = 'wastage' then
      v_change := -(v_line ->> 'qty')::numeric;
    else
      select coalesce(sum(qty), 0) into v_now from public.stock_movements
      where outlet_id = v_outlet.id and raw_material_id = (v_line ->> 'materialId')::uuid;
      v_change := (v_line ->> 'qty')::numeric - v_now;
    end if;
    if v_change <> 0 then
      insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise, reason)
      select v_outlet.org_id, v_outlet.id, m.id, v_kind, v_change, m.cost_paise_per_unit,
             nullif(trim(coalesce(p ->> 'reason', '')), '')
      from public.raw_materials m
      where m.id = (v_line ->> 'materialId')::uuid and m.org_id = v_outlet.org_id;
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

-- p: { fromOutletId, toOutletId, note?, lines: [{ materialId, qty }] }
create function public.transfer_stock(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from public.outlets := private.runs_outlet((p ->> 'fromOutletId')::uuid);
  v_to public.outlets := private.runs_outlet((p ->> 'toOutletId')::uuid);
  v_id uuid := gen_random_uuid();
  v_line jsonb;
begin
  if v_from.id = v_to.id or v_from.org_id <> v_to.org_id then
    raise exception 'Pick two different outlets.' using errcode = '22023';
  end if;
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

grant execute on function public.record_purchase, public.record_stock, public.transfer_stock to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Stock levels, per outlet and material (security invoker: the reader's outlets only).
-- ---------------------------------------------------------------------------------------------

create view public.stock_levels with (security_invoker = true) as
select o.org_id, o.id as outlet_id, o.name as outlet_name, m.id as raw_material_id, m.name, m.unit,
       m.cost_paise_per_unit, m.low_stock_at,
       coalesce(s.qty, 0) as qty,
       coalesce(s.qty, 0) <= m.low_stock_at as is_low,
       round(coalesce(s.qty, 0) * m.cost_paise_per_unit)::bigint as value_paise,
       s.last_at
from public.outlets o
join public.raw_materials m on m.org_id = o.org_id and m.is_active
left join (
  select outlet_id, raw_material_id, sum(qty) as qty, max(created_at) as last_at
  from public.stock_movements group by outlet_id, raw_material_id
) s on s.outlet_id = o.id and s.raw_material_id = m.id
where o.is_active;

revoke all on public.stock_levels from anon;
grant select on public.stock_levels to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Profit and loss now counts the cost of items sold: stock used by sales (less voids), at what
-- it cost when it was used.
-- ---------------------------------------------------------------------------------------------

create or replace function public.profit_and_loss(p_org uuid, p_from date, p_to date, p_outlet uuid default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with paid as (
    select * from public.orders
    where org_id = p_org and status = 'paid' and business_date between p_from and p_to
      and (p_outlet is null or outlet_id = p_outlet)
  ),
  spent as (
    select * from public.expenses
    where org_id = p_org and deleted_at is null and spent_on between p_from and p_to
      and (p_outlet is null or outlet_id = p_outlet)
  ),
  sales as (
    select coalesce(sum(total_paise), 0)::bigint as gross,
           coalesce(sum(cgst_paise + sgst_paise), 0)::bigint as gst,
           coalesce(sum(discount_paise), 0)::bigint as discounts,
           count(*) as bills
    from paid
  ),
  costs as (
    select coalesce(round(-sum(qty * unit_cost_paise)), 0)::bigint as cogs
    from public.stock_movements
    where org_id = p_org and kind in ('sale', 'void') and business_date between p_from and p_to
      and (p_outlet is null or outlet_id = p_outlet)
  ),
  waste as (
    select coalesce(round(-sum(qty * unit_cost_paise)), 0)::bigint as wastage
    from public.stock_movements
    where org_id = p_org and kind = 'wastage' and business_date between p_from and p_to
      and (p_outlet is null or outlet_id = p_outlet)
  ),
  totals as (
    select (select coalesce(sum(amount_paise), 0) from spent)::bigint as expenses
  )
  select jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'bills', sales.bills,
    'salesPaise', sales.gross,
    'gstPaise', sales.gst,
    'netSalesPaise', sales.gross - sales.gst,
    'discountPaise', sales.discounts,
    'cogsPaise', costs.cogs,
    'wastagePaise', waste.wastage,
    'grossProfitPaise', sales.gross - sales.gst - costs.cogs - waste.wastage,
    'expensesPaise', totals.expenses,
    'netProfitPaise', sales.gross - sales.gst - costs.cogs - waste.wastage - totals.expenses,
    'expenseCategories', coalesce((
      select jsonb_agg(jsonb_build_object('category', c.category, 'amountPaise', c.amount)
                       order by c.amount desc)
      from (select category, sum(amount_paise)::bigint as amount from spent group by category) c
    ), '[]'::jsonb),
    'months', coalesce((
      select jsonb_agg(m order by m ->> 'month')
      from (
        select jsonb_build_object(
          'month', to_char(d.month, 'YYYY-MM'),
          'netSalesPaise', coalesce(s.net, 0),
          'expensesPaise', coalesce(e.amount, 0)
        ) as m
        from (
          select distinct date_trunc('month', day)::date as month
          from generate_series(p_from, p_to, interval '1 day') day
        ) d
        left join (
          select date_trunc('month', business_date)::date as month,
                 sum(total_paise - cgst_paise - sgst_paise)::bigint as net
          from paid group by 1
        ) s on s.month = d.month
        left join (
          select date_trunc('month', spent_on)::date as month, sum(amount_paise)::bigint as amount
          from spent group by 1
        ) e on e.month = d.month
      ) months
    ), '[]'::jsonb)
  )
  from sales, costs, waste, totals;
$$;
