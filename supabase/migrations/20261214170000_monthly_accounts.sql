-- Monthly accounts for the CA (14 Dec 2026): a second Google Sheet per outlet with the month's
-- profit and loss and month-end balance sheet, filled from what Counter already records (sales,
-- discounts, GST, purchases, stock from the ledger, expenses, platform commission, drawer cash,
-- customer dues and advances, cash the owner took from the drawer). The owner types in only what
-- Counter can't know: bank balance, supplier dues, loans, other assets and liabilities, capital,
-- other drawings, and fixed assets. Closing stock is the ledger's value at month end, so it is
-- next month's opening stock by construction.

-- ---------------------------------------------------------------------------------------------
-- What the owner enters. Balances carry forward: a month left blank uses the last one entered.
-- ---------------------------------------------------------------------------------------------
create table public.account_entries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  outlet_id uuid not null,
  month date not null check (extract(day from month) = 1),
  bank_paise bigint check (bank_paise between -100000000000 and 100000000000),
  supplier_dues_paise bigint check (supplier_dues_paise between 0 and 100000000000),
  loans_paise bigint check (loans_paise between 0 and 100000000000),
  other_assets_paise bigint check (other_assets_paise between 0 and 100000000000),
  other_liabilities_paise bigint check (other_liabilities_paise between 0 and 100000000000),
  capital_paise bigint check (capital_paise between -100000000000 and 100000000000),
  -- This month only: money or goods the owner took that didn't come out of a cash drawer.
  drawings_paise bigint check (drawings_paise between 0 and 100000000000),
  note text check (length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (outlet_id, month),
  foreign key (outlet_id, org_id) references public.outlets (id, org_id) on delete cascade
);
comment on table public.account_entries is
  'Month-end figures the owner types in for the CA workbook. Null: carry the last one (drawings: none).';
create index account_entries_org_id_idx on public.account_entries (org_id);
create index account_entries_created_at_idx on public.account_entries (created_at);

create table public.fixed_assets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  outlet_id uuid not null,
  name text not null check (length(trim(name)) between 1 and 120),
  bought_on date not null,
  cost_paise bigint not null check (cost_paise > 0 and cost_paise <= 100000000000),
  sold_on date check (sold_on >= bought_on),
  created_at timestamptz not null default now(),
  foreign key (outlet_id, org_id) references public.outlets (id, org_id) on delete cascade
);
comment on table public.fixed_assets is
  'Machines, furniture and fittings, at cost. Depreciation is left to the CA.';
create index fixed_assets_org_id_idx on public.fixed_assets (org_id);
create index fixed_assets_outlet_id_idx on public.fixed_assets (outlet_id);
create index fixed_assets_created_at_idx on public.fixed_assets (created_at);

alter table public.account_entries enable row level security;
alter table public.fixed_assets enable row level security;
-- The business's books: owners only, read and write.
create policy "owners keep the accounts" on public.account_entries
  for all to authenticated
  using (private.has_org_role(org_id, '{owner}'))
  with check (private.has_org_role(org_id, '{owner}'));
create policy "owners keep fixed assets" on public.fixed_assets
  for all to authenticated
  using (private.has_org_role(org_id, '{owner}'))
  with check (private.has_org_role(org_id, '{owner}'));
grant select, insert, update, delete on public.account_entries, public.fixed_assets to authenticated;
revoke all on public.account_entries, public.fixed_assets from anon;

create trigger account_entries_back_office_lock before insert or update or delete on public.account_entries
  for each row execute function private.guard_back_office();
create trigger fixed_assets_back_office_lock before insert or update or delete on public.fixed_assets
  for each row execute function private.guard_back_office();

create or replace function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger account_entries_touch before update on public.account_entries
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------------------------
-- Stock at cost on a day: the ledger's quantity, at the last cost paid on or before that day
-- (the material's cost when nothing was bought yet). Below zero counts as none.
-- ---------------------------------------------------------------------------------------------
create or replace function private.stock_value_at(p_outlet uuid, p_day date)
returns bigint
language sql stable
set search_path = ''
as $$
  with q as (
    select s.raw_material_id, sum(s.qty) as qty
    from public.stock_movements s
    where s.outlet_id = p_outlet
      and coalesce(s.business_date, (s.created_at at time zone 'Asia/Kolkata')::date) <= p_day
    group by s.raw_material_id
  )
  select coalesce(round(sum(greatest(q.qty, 0) * coalesce(c.cost, m.cost_paise_per_unit, 0))), 0)::bigint
  from q
  join public.raw_materials m on m.id = q.raw_material_id
  left join lateral (
    select s.unit_cost_paise as cost from public.stock_movements s
    where s.org_id = m.org_id and s.raw_material_id = q.raw_material_id
      and s.unit_cost_paise is not null
      and s.kind in ('opening', 'purchase', 'transfer_in', 'production_in')
      and coalesce(s.business_date, (s.created_at at time zone 'Asia/Kolkata')::date) <= p_day
    order by coalesce(s.business_date, (s.created_at at time zone 'Asia/Kolkata')::date) desc,
             s.created_at desc
    limit 1
  ) c on true;
$$;

-- The latest value the owner entered for a column, on or before a month.
create or replace function private.entry_at(p_outlet uuid, p_month date, p_col text)
returns bigint
language sql stable
set search_path = ''
as $$
  select (to_jsonb(e) ->> p_col)::bigint from public.account_entries e
  where e.outlet_id = p_outlet and e.month <= p_month and to_jsonb(e) ->> p_col is not null
  order by e.month desc limit 1;
$$;

-- ---------------------------------------------------------------------------------------------
-- One month's numbers at an outlet. "Month end" is the last business day of the month, or
-- today's business day for the month still running.
-- ---------------------------------------------------------------------------------------------
create or replace function private.month_accounts(p_outlet uuid, p_month date, p_today date)
returns jsonb
language sql stable
set search_path = ''
as $$
  with r as (
    select p_month as m_from,
      least((p_month + interval '1 month' - interval '1 day')::date, p_today) as m_to
  ),
  paid as (
    select o.* from public.orders o, r
    where o.outlet_id = p_outlet and o.status = 'paid' and o.business_date between r.m_from and r.m_to
  ),
  pay as (
    select p.mode::text as mode, sum(p.amount_paise) as paise
    from public.payments p join paid on paid.id = p.order_id group by p.mode
  ),
  moved as (
    select s.kind, round(sum(s.qty * coalesce(s.unit_cost_paise, m.cost_paise_per_unit, 0)))::bigint as paise
    from public.stock_movements s join public.raw_materials m on m.id = s.raw_material_id, r
    where s.outlet_id = p_outlet and s.kind in ('transfer_in', 'transfer_out')
      and coalesce(s.business_date, (s.created_at at time zone 'Asia/Kolkata')::date) between r.m_from and r.m_to
    group by s.kind
  )
  select jsonb_build_object(
    'month', p_month,
    'monthEnd', r.m_to,
    'billsPaise', (select coalesce(sum(total_paise), 0) from paid),
    'discountPaise', (select coalesce(sum(discount_paise), 0) from paid),
    'gstPaise', (select coalesce(sum(cgst_paise + sgst_paise), 0) from paid),
    'payments', jsonb_build_object(
      'cash', coalesce((select paise from pay where mode = 'cash'), 0),
      'upi', coalesce((select paise from pay where mode = 'upi'), 0),
      'card', coalesce((select paise from pay where mode = 'card'), 0),
      'online', coalesce((select paise from pay where mode = 'online'), 0),
      'due', coalesce((select paise from pay where mode = 'due'), 0),
      'advance', coalesce((select paise from pay where mode = 'advance'), 0)),
    'platformFeesPaise', (select coalesce(sum(round(total_paise * coalesce(channel_fee_bp, 0) / 10000.0)), 0)::bigint
                          from paid where channel is not null),
    'purchasesPaise', (select coalesce(sum(pu.total_paise), 0) from public.purchases pu
                       where pu.outlet_id = p_outlet and pu.purchased_on between r.m_from and r.m_to),
    'fromStorePaise', coalesce((select paise from moved where kind = 'transfer_in'), 0),
    'sentOutPaise', -coalesce((select paise from moved where kind = 'transfer_out'), 0),
    'openingStockPaise', private.stock_value_at(p_outlet, r.m_from - 1),
    'closingStockPaise', private.stock_value_at(p_outlet, r.m_to),
    'expenses', coalesce((
      select jsonb_agg(jsonb_build_object('category', e.category, 'amountPaise', e.paise) order by e.category)
      from (
        select x.category, sum(x.amount_paise) as paise from public.expenses x
        where x.outlet_id = p_outlet and x.deleted_at is null and x.spent_on between r.m_from and r.m_to
        group by x.category
      ) e), '[]'::jsonb),
    'drawerDrawingsPaise', (
      select coalesce(sum(c.amount_paise), 0) from public.cash_movements c
      join public.shifts s on s.id = c.shift_id
      where c.outlet_id = p_outlet and c.purpose = 'withdrawal'
        and s.business_date between r.m_from and r.m_to),
    'cashInHandPaise', (
      select coalesce(sum(x.counted), 0) from (
        select distinct on (s.device_id) s.counted_cash_paise as counted
        from public.shifts s
        where s.outlet_id = p_outlet and s.closed_at is not null and s.business_date <= r.m_to
        order by s.device_id, s.business_date desc, s.closed_at desc
      ) x),
    'customerDuesPaise', (
      select coalesce(sum(p.amount_paise), 0) from public.payments p
      join public.orders o on o.id = p.order_id
      where o.outlet_id = p_outlet and o.status = 'paid' and p.mode = 'due' and o.business_date <= r.m_to
    ) - (
      select coalesce(sum(c.amount_paise), 0) from public.customer_receipts c
      where c.outlet_id = p_outlet and c.kind = 'due' and c.business_date <= r.m_to),
    'advancesHeldPaise', (
      select coalesce(sum(case c.kind when 'advance' then c.amount_paise when 'refund' then -c.amount_paise else 0 end), 0)
      from public.customer_receipts c
      where c.outlet_id = p_outlet and c.business_date <= r.m_to
    ) - (
      select coalesce(sum(p.amount_paise), 0) from public.payments p
      join public.orders o on o.id = p.order_id
      where o.outlet_id = p_outlet and o.status = 'paid' and p.mode = 'advance' and o.business_date <= r.m_to),
    'fixedAssetsPaise', (
      select coalesce(sum(f.cost_paise), 0) from public.fixed_assets f
      where f.outlet_id = p_outlet and f.bought_on <= r.m_to and (f.sold_on is null or f.sold_on > r.m_to)),
    'entries', jsonb_build_object(
      'bankPaise', private.entry_at(p_outlet, p_month, 'bank_paise'),
      'supplierDuesPaise', private.entry_at(p_outlet, p_month, 'supplier_dues_paise'),
      'loansPaise', private.entry_at(p_outlet, p_month, 'loans_paise'),
      'otherAssetsPaise', private.entry_at(p_outlet, p_month, 'other_assets_paise'),
      'otherLiabilitiesPaise', private.entry_at(p_outlet, p_month, 'other_liabilities_paise'),
      'capitalPaise', private.entry_at(p_outlet, p_month, 'capital_paise'),
      'drawingsPaise', (select e.drawings_paise from public.account_entries e
                        where e.outlet_id = p_outlet and e.month = p_month))
  )
  from r;
$$;

-- ---------------------------------------------------------------------------------------------
-- The accounts workbook's data: every month since the outlet's first record (so profit and
-- drawings to date are whole), and this financial year's daily sales, purchases and expenses.
-- In a year's first two months the year before is shown too, so its March can still be closed.
-- ---------------------------------------------------------------------------------------------
create or replace function public.outlet_accounts_export(p_outlet uuid)
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_outlet public.outlets;
  v_org public.orgs;
  v_today date;
  v_month date;
  v_first date;
  v_shown date;
  v_fy date;
begin
  select * into v_outlet from public.outlets where id = p_outlet;
  if v_outlet.id is null
     or ((select auth.role()) is distinct from 'service_role'
         and not private.has_org_role(v_outlet.org_id, array['owner']::public.app_role[])) then
    raise exception 'Only the owner can see the accounts.' using errcode = '42501';
  end if;
  select * into v_org from public.orgs where id = v_outlet.org_id;
  v_today := private.business_day_now(v_org.id);
  v_month := date_trunc('month', v_today)::date;
  v_first := date_trunc('month', least(
    v_month,
    (select min(business_date) from public.orders where outlet_id = p_outlet),
    (select min(purchased_on) from public.purchases where outlet_id = p_outlet),
    (select min(spent_on) from public.expenses where outlet_id = p_outlet and deleted_at is null),
    (select min(business_date) from public.stock_movements where outlet_id = p_outlet),
    (select min(month) from public.account_entries where outlet_id = p_outlet),
    (select min(bought_on) from public.fixed_assets where outlet_id = p_outlet)
  ))::date;
  v_first := greatest(v_first, (v_month - interval '47 months')::date);
  -- April of the financial year two months back.
  v_fy := (v_month - interval '2 months')::date;
  v_shown := make_date(extract(year from v_fy)::int - case when extract(month from v_fy) < 4 then 1 else 0 end, 4, 1);
  v_shown := greatest(v_shown, v_first);

  return jsonb_build_object(
    'orgName', v_org.name,
    'outletName', v_outlet.name,
    'gstScheme', v_org.gst_scheme,
    'shownFrom', v_shown,
    'today', v_today,
    'months', (
      select jsonb_agg(private.month_accounts(p_outlet, m::date, v_today) order by m)
      from generate_series(v_first, v_month, interval '1 month') m),
    'days', coalesce((
      select jsonb_agg(to_jsonb(d) order by d.day)
      from (
        select o.business_date as day, count(*) as bills,
          sum(o.total_paise) as "billsPaise", sum(o.discount_paise) as "discountPaise",
          sum(o.cgst_paise + o.sgst_paise) as "gstPaise",
          coalesce(sum(p.cash), 0) as "cashPaise", coalesce(sum(p.upi), 0) as "upiPaise",
          coalesce(sum(p.card), 0) as "cardPaise", coalesce(sum(p.onl), 0) as "onlinePaise",
          coalesce(sum(p.due), 0) as "duePaise", coalesce(sum(p.adv), 0) as "advancePaise"
        from public.orders o
        left join lateral (
          select sum(x.amount_paise) filter (where x.mode = 'cash') as cash,
                 sum(x.amount_paise) filter (where x.mode = 'upi') as upi,
                 sum(x.amount_paise) filter (where x.mode = 'card') as card,
                 sum(x.amount_paise) filter (where x.mode::text = 'online') as onl,
                 sum(x.amount_paise) filter (where x.mode = 'due') as due,
                 sum(x.amount_paise) filter (where x.mode = 'advance') as adv
          from public.payments x where x.order_id = o.id
        ) p on true
        where o.outlet_id = p_outlet and o.status = 'paid' and o.business_date between v_shown and v_today
        group by o.business_date
      ) d), '[]'::jsonb),
    'purchases', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', pu.purchased_on, 'vendor', v.name, 'invoice', pu.invoice_ref,
        'amountPaise', pu.total_paise, 'note', pu.note) order by pu.purchased_on, pu.created_at)
      from public.purchases pu left join public.vendors v on v.id = pu.vendor_id
      where pu.outlet_id = p_outlet and pu.purchased_on between v_shown and v_today), '[]'::jsonb),
    'expenses', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', e.spent_on, 'category', e.category, 'amountPaise', e.amount_paise,
        'paidVia', e.paid_via, 'vendor', e.vendor, 'note', e.note) order by e.spent_on, e.created_at)
      from public.expenses e
      where e.outlet_id = p_outlet and e.deleted_at is null and e.spent_on between v_shown and v_today), '[]'::jsonb),
    'fixedAssets', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', f.name, 'boughtOn', f.bought_on, 'costPaise', f.cost_paise, 'soldOn', f.sold_on)
        order by f.bought_on, f.name)
      from public.fixed_assets f where f.outlet_id = p_outlet), '[]'::jsonb),
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'month', e.month, 'bankPaise', e.bank_paise, 'supplierDuesPaise', e.supplier_dues_paise,
        'loansPaise', e.loans_paise, 'otherAssetsPaise', e.other_assets_paise,
        'otherLiabilitiesPaise', e.other_liabilities_paise, 'capitalPaise', e.capital_paise,
        'drawingsPaise', e.drawings_paise, 'note', e.note) order by e.month)
      from public.account_entries e where e.outlet_id = p_outlet), '[]'::jsonb)
  );
end;
$$;
revoke execute on function public.outlet_accounts_export(uuid) from public, anon;
grant execute on function public.outlet_accounts_export(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- The sync keeps the accounts workbook next to the outlet's sheet.
-- ---------------------------------------------------------------------------------------------
alter table public.outlet_sheets
  add column accounts_spreadsheet_id text check (accounts_spreadsheet_id ~ '^[A-Za-z0-9_-]{20,100}$');

drop function public.sheet_jobs(integer, uuid);
create function public.sheet_jobs(p_limit integer default 25, p_org uuid default null)
returns table (org_id uuid, org_name text, customer_code text, outlet_id uuid, outlet_name text,
  outlet_code text, spreadsheet_id text, accounts_spreadsheet_id text, folder_id text,
  shared_with text[], owner_emails text[])
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_server boolean := (select auth.role()) is not distinct from 'service_role';
begin
  if p_org is null and not v_server then
    raise exception 'Server only.' using errcode = '42501';
  end if;
  if p_org is not null and not v_server
     and not private.has_org_role(p_org, array['owner']::public.app_role[]) then
    raise exception 'Only the owner can update the sheets.' using errcode = '42501';
  end if;
  if p_org is not null and private.subscription_state(p_org) ->> 'state' = 'locked' then
    raise exception 'The back office is locked. Renew to update the sheets.' using errcode = 'P0001';
  end if;
  if p_org is not null and not v_server and exists (
    select 1 from public.outlet_sheets s
    where s.org_id = p_org and s.last_attempt_at > now() - interval '1 minute'
  ) then
    raise exception 'Updated a moment ago. Try again in a minute.' using errcode = 'P0001';
  end if;

  return query
  select o.org_id, g.name, g.customer_code, o.id, o.name, o.code, s.spreadsheet_id,
         s.accounts_spreadsheet_id, f.folder_id,
         coalesce(f.shared_with, '{}'),
         coalesce((
           select array_agg(distinct lower(u.email))
           from public.memberships m join auth.users u on u.id = m.user_id
           where m.org_id = o.org_id and m.role = 'owner' and m.is_active
             and u.email is not null and u.email not like '%@staff.invalid'
         ), '{}')
  from public.outlets o
  join public.orgs g on g.id = o.org_id
  left join public.outlet_sheets s on s.outlet_id = o.id
  left join public.org_sheets f on f.org_id = o.org_id
  where o.is_active and not o.is_store
    and (case when p_org is null
              then private.subscription_state(o.org_id) ->> 'state' is distinct from 'locked'
                   and (s.spreadsheet_id is null or s.last_attempt_at is null
                        or s.last_attempt_at < now() - interval '50 minutes')
              else o.org_id = p_org end)
  order by s.spreadsheet_id is not null, s.last_attempt_at nulls first, g.name, o.name
  limit greatest(1, least(p_limit, 100));
end;
$$;
revoke execute on function public.sheet_jobs(integer, uuid) from public, anon;
grant execute on function public.sheet_jobs(integer, uuid) to authenticated, service_role;
