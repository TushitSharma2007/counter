-- Expenses and a simple profit and loss (CLAUDE.md §5 item 8).
--
-- An expense belongs to one outlet, or to the whole business (outlet_id null: rent of an office,
-- the accountant). Owners record and see everything; managers only their own outlets' expenses.
-- Nothing is deleted: a removed expense keeps its row with deleted_at, so the books can be traced.

create table public.expenses (
  -- UUIDv7 from the device.
  id uuid primary key,
  org_id uuid not null references public.orgs (id) on delete cascade,
  outlet_id uuid,
  spent_on date not null,
  category text not null check (length(trim(category)) between 1 and 40),
  amount_paise bigint not null check (amount_paise > 0 and amount_paise <= 100000000000),
  paid_via text not null check (paid_via in ('cash', 'upi', 'bank', 'card', 'cheque')),
  vendor text check (length(vendor) <= 80),
  note text check (length(note) <= 300),
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key (outlet_id, org_id) references public.outlets (id, org_id)
);

create index expenses_org_id_idx on public.expenses (org_id);
create index expenses_outlet_id_idx on public.expenses (outlet_id);
create index expenses_org_day_idx on public.expenses (org_id, spent_on);
create index expenses_created_at_idx on public.expenses (created_at);

create trigger expenses_touch before update on public.expenses
  for each row execute function private.touch_updated_at();

revoke all on public.expenses from anon;
revoke delete on public.expenses from authenticated;
alter table public.expenses enable row level security;

-- Owners: the whole business. Managers: expenses of outlets they run (not business-wide ones).
create function private.can_keep_expense(p_org uuid, p_outlet uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_org_role(p_org, '{owner}')
      or (p_outlet is not null
          and private.has_org_role(p_org, '{manager}')
          and private.can_access_outlet(p_outlet));
$$;
revoke all on function private.can_keep_expense from public, anon;
grant execute on function private.can_keep_expense to authenticated;

create policy "owners and managers read expenses" on public.expenses
  for select to authenticated using (private.can_keep_expense(org_id, outlet_id));
create policy "owners and managers add expenses" on public.expenses
  for insert to authenticated
  with check (private.can_keep_expense(org_id, outlet_id) and created_by = (select auth.uid()));
create policy "owners and managers correct expenses" on public.expenses
  for update to authenticated
  using (private.can_keep_expense(org_id, outlet_id))
  with check (private.can_keep_expense(org_id, outlet_id));

-- ---------------------------------------------------------------------------------------------
-- Profit and loss for a range. security invoker, so a manager's figures cover their outlets.
-- Sales are counted without GST (GST collected is owed to the government, not income).
-- Cost of items sold comes from stock used by recipes once inventory is set up (unit 5).
-- ---------------------------------------------------------------------------------------------

create function public.profit_and_loss(p_org uuid, p_from date, p_to date, p_outlet uuid default null)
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
  costs as (select 0::bigint as cogs),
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
    'grossProfitPaise', sales.gross - sales.gst - costs.cogs,
    'expensesPaise', totals.expenses,
    'netProfitPaise', sales.gross - sales.gst - costs.cogs - totals.expenses,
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
  from sales, costs, totals;
$$;

grant execute on function public.profit_and_loss to authenticated;
