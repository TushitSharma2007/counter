-- Google Sheets that keep themselves updated (docs/PARITY_PLAN.md §8).
--
-- The owner (or the seller, on their behalf) makes a Google Sheet, shares it with Counter's
-- service account as an editor, and pastes its link. The sheets-sync edge function then rewrites
-- a few tabs (Daily, Items, Day close, Stock, Expenses) every hour, and on "Update now".

create table public.sheet_links (
  org_id uuid primary key references public.orgs (id) on delete cascade,
  spreadsheet_id text not null check (spreadsheet_id ~ '^[A-Za-z0-9_-]{20,100}$'),
  added_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  -- Written by the edge function (service role) after each try.
  last_attempt_at timestamptz,
  last_synced_at timestamptz,
  last_error text check (length(last_error) <= 300)
);
create index sheet_links_created_at_idx on public.sheet_links (created_at);

alter table public.sheet_links enable row level security;
create policy "owners read their sheet link" on public.sheet_links
  for select to authenticated using (private.has_org_role(org_id, array['owner']::public.app_role[]));
create policy "owners add a sheet link" on public.sheet_links
  for insert to authenticated with check (private.has_org_role(org_id, array['owner']::public.app_role[]));
create policy "owners change their sheet link" on public.sheet_links
  for update to authenticated using (private.has_org_role(org_id, array['owner']::public.app_role[]))
  with check (private.has_org_role(org_id, array['owner']::public.app_role[]));
create policy "owners remove their sheet link" on public.sheet_links
  for delete to authenticated using (private.has_org_role(org_id, array['owner']::public.app_role[]));

-- Owners may change only which sheet; the sync results are the server's.
revoke update on public.sheet_links from authenticated;
grant update (spreadsheet_id) on public.sheet_links to authenticated;

create trigger sheet_links_back_office_lock before insert or update or delete on public.sheet_links
  for each row execute function private.guard_back_office();

-- A new sheet starts fresh: forget the old one's results.
create function private.reset_sheet_link()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.spreadsheet_id is distinct from old.spreadsheet_id then
    new.last_synced_at := null;
    new.last_error := null;
    new.last_attempt_at := null;
    new.added_by := auth.uid();
  end if;
  return new;
end;
$$;
create trigger sheet_links_reset before update on public.sheet_links
  for each row execute function private.reset_sheet_link();

-- ---------------------------------------------------------------------------------------------
-- What goes into the sheet: last month and this month so far, by business day and outlet, plus
-- stock as it is now. Amounts in paise. The owner, or the service role (the hourly run).
-- ---------------------------------------------------------------------------------------------
create function public.sheet_export(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org public.orgs;
  v_to date;
  v_from date;
begin
  if (select auth.role()) is distinct from 'service_role'
     and not private.has_org_role(p_org, array['owner']::public.app_role[]) then
    raise exception 'Only the owner can export to a sheet.' using errcode = '42501';
  end if;
  select * into v_org from public.orgs where id = p_org;
  v_to := ((now() at time zone 'Asia/Kolkata') - make_interval(hours => v_org.day_close_hour))::date;
  v_from := (date_trunc('month', v_to) - interval '1 month')::date;

  return jsonb_build_object(
    'orgName', v_org.name,
    'from', v_from,
    'to', v_to,
    'days', coalesce((
      select jsonb_agg(d order by d ->> 'day' desc, d ->> 'outlet')
      from (
        select jsonb_build_object(
          'day', x.day, 'outlet', o.name,
          'bills', coalesce(b.bills, 0), 'salesPaise', coalesce(b.sales, 0),
          'cashPaise', coalesce(pm.cash, 0), 'upiPaise', coalesce(pm.upi, 0), 'cardPaise', coalesce(pm.card, 0),
          'duePaise', coalesce(pm.due, 0), 'advancePaise', coalesce(pm.adv, 0),
          'duesReceivedPaise', coalesce(rc.dues, 0),
          'discountPaise', coalesce(b.disc, 0), 'taxPaise', coalesce(b.tax, 0),
          'voids', coalesce(b.voids, 0), 'voidPaise', coalesce(b.void_paise, 0),
          'expensesPaise', coalesce(ex.amount, 0)
        ) as d
        from public.outlets o
        cross join generate_series(v_from, v_to, interval '1 day') as x(day)
        left join lateral (
          select count(*) filter (where status = 'paid') as bills,
                 sum(total_paise) filter (where status = 'paid') as sales,
                 sum(discount_paise) filter (where status = 'paid') as disc,
                 sum(cgst_paise + sgst_paise) filter (where status = 'paid') as tax,
                 count(*) filter (where status = 'void') as voids,
                 sum(total_paise) filter (where status = 'void') as void_paise
          from public.orders where outlet_id = o.id and business_date = x.day::date
        ) b on true
        left join lateral (
          select sum(p.amount_paise) filter (where p.mode::text = 'cash') as cash,
                 sum(p.amount_paise) filter (where p.mode::text = 'upi') as upi,
                 sum(p.amount_paise) filter (where p.mode::text = 'card') as card,
                 sum(p.amount_paise) filter (where p.mode::text = 'due') as due,
                 sum(p.amount_paise) filter (where p.mode::text = 'advance') as adv
          from public.payments p join public.orders od on od.id = p.order_id
          where od.outlet_id = o.id and od.business_date = x.day::date and od.status = 'paid'
        ) pm on true
        left join lateral (
          select sum(amount_paise) filter (where kind = 'due') as dues
          from public.customer_receipts where outlet_id = o.id and business_date = x.day::date
        ) rc on true
        left join lateral (
          select sum(amount_paise) as amount from public.expenses
          where outlet_id = o.id and spent_on = x.day::date and deleted_at is null
        ) ex on true
        where o.org_id = p_org and o.is_active
          and (b.bills > 0 or b.voids > 0 or ex.amount is not null or rc.dues is not null)
      ) days
    ), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', x.business_date, 'outlet', x.outlet, 'item', x.name, 'size', x.variant_name,
        'qty', x.qty, 'netPaise', x.net
      ) order by x.business_date desc, x.outlet, x.net desc)
      from (
        select od.business_date, o.name as outlet, i.name, i.variant_name, sum(i.qty) as qty,
               sum(i.line_total_paise - i.discount_paise) as net
        from public.order_items i
        join public.orders od on od.id = i.order_id and od.status = 'paid'
        join public.outlets o on o.id = od.outlet_id
        where od.org_id = p_org and od.business_date between v_from and v_to
        group by od.business_date, o.name, i.name, i.variant_name
        limit 20000
      ) x
    ), '[]'::jsonb),
    'closes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', s.business_date, 'outlet', o.name, 'counter', d.code,
        'openedBy', s.opened_by_name, 'closedBy', s.closed_by_name, 'closedAt', s.closed_at,
        'openingPaise', s.opening_cash_paise, 'expectedPaise', s.expected_cash_paise,
        'countedPaise', s.counted_cash_paise, 'upiCountedPaise', s.counted_upi_paise,
        'cardCountedPaise', s.counted_card_paise
      ) order by s.business_date desc, o.name, d.code)
      from public.shifts s
      join public.outlets o on o.id = s.outlet_id
      join public.devices d on d.id = s.device_id
      where s.org_id = p_org and s.business_date between v_from and v_to
    ), '[]'::jsonb),
    'stock', coalesce((
      select jsonb_agg(jsonb_build_object(
        'outlet', sl.outlet_name, 'material', sl.name, 'unit', sl.unit, 'qty', sl.qty,
        'lowAt', sl.low_stock_at, 'valuePaise', sl.value_paise, 'isLow', sl.is_low and sl.low_stock_at > 0
      ) order by sl.outlet_name, sl.name)
      from public.stock_levels sl where sl.org_id = p_org
    ), '[]'::jsonb),
    'expenses', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', e.spent_on, 'outlet', o.name, 'category', e.category, 'amountPaise', e.amount_paise,
        'paidVia', e.paid_via, 'vendor', e.vendor, 'note', e.note
      ) order by e.spent_on desc, e.created_at desc)
      from public.expenses e left join public.outlets o on o.id = e.outlet_id
      where e.org_id = p_org and e.spent_on between v_from and v_to and e.deleted_at is null
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.sheet_export from public, anon;
grant execute on function public.sheet_export to authenticated, service_role;

-- The hourly run: linked cafés not tried in the last 50 minutes, oldest first. Locked ones are
-- left out (the back office is what they pay for).
create function public.sheet_due_orgs(p_limit int default 20)
returns table (org_id uuid, spreadsheet_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select l.org_id, l.spreadsheet_id
  from public.sheet_links l
  where (l.last_attempt_at is null or l.last_attempt_at < now() - interval '50 minutes')
    and private.subscription_state(l.org_id) ->> 'state' is distinct from 'locked'
  order by l.last_attempt_at nulls first
  limit greatest(1, least(p_limit, 50));
$$;

revoke all on function public.sheet_due_orgs from public, anon, authenticated;
grant execute on function public.sheet_due_orgs to service_role;
