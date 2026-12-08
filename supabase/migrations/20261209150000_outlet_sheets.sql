-- Google Sheets, v2: one sheet per outlet, made by Counter itself (docs/PARITY_PLAN.md §8).
--
-- The seller connects their own Google account once, in Counter HQ. From then on Counter makes a
-- folder in the seller's Drive for every café (shared with its owners, who may edit) and a sheet
-- in it for every outlet, then rewrites that sheet's tabs every hour: Cash (one tab per month,
-- laid out like the café's own Excel), Daily sales, Items, Categories, Stock and Expenses.
--
-- This replaces the first version (owner pastes a sheet shared with a service account): Google
-- gives service accounts no Drive space, so they can't make sheets. Nobody had linked one yet.

drop function public.sheet_due_orgs(int);
drop function public.sheet_export(uuid);
drop table public.sheet_links;
drop function private.reset_sheet_link();

-- ---------------------------------------------------------------------------------------------
-- The seller's Google account. In the private schema (the API can't see it); only the RPCs
-- below, for the service role, read or write it. The refresh token reaches only files Counter
-- made itself (scope drive.file).
-- ---------------------------------------------------------------------------------------------
create table private.google_account (
  id boolean primary key default true check (id),
  email text not null check (length(email) between 3 and 254),
  client_id text not null check (length(client_id) between 10 and 300),
  client_secret text not null check (length(client_secret) between 5 and 300),
  refresh_token text not null check (length(refresh_token) between 10 and 2000),
  root_folder_id text check (root_folder_id ~ '^[A-Za-z0-9_-]{10,100}$'),
  connected_at timestamptz not null default now()
);
revoke all on private.google_account from public, anon, authenticated;

-- Folders and sheets, written only by the server (HQ and the sheets-sync function).
create table public.org_sheets (
  org_id uuid primary key references public.orgs (id) on delete cascade,
  folder_id text not null check (folder_id ~ '^[A-Za-z0-9_-]{10,100}$'),
  -- Owner emails the folder is shared with (as editors).
  shared_with text[] not null default '{}',
  created_at timestamptz not null default now()
);
create index org_sheets_created_at_idx on public.org_sheets (created_at);

create table public.outlet_sheets (
  outlet_id uuid primary key references public.outlets (id) on delete cascade,
  org_id uuid not null references public.orgs (id) on delete cascade,
  spreadsheet_id text check (spreadsheet_id ~ '^[A-Za-z0-9_-]{20,100}$'),
  created_at timestamptz not null default now(),
  last_attempt_at timestamptz,
  last_synced_at timestamptz,
  last_error text check (length(last_error) <= 300)
);
create index outlet_sheets_org_id_idx on public.outlet_sheets (org_id);
create index outlet_sheets_created_at_idx on public.outlet_sheets (created_at);

alter table public.org_sheets enable row level security;
alter table public.outlet_sheets enable row level security;
create policy "owners see their folder" on public.org_sheets
  for select to authenticated using (private.has_org_role(org_id, array['owner']::public.app_role[]));
create policy "owners see their outlet sheets" on public.outlet_sheets
  for select to authenticated using (private.has_org_role(org_id, array['owner']::public.app_role[]));
revoke all on public.org_sheets, public.outlet_sheets from anon;
revoke insert, update, delete on public.org_sheets, public.outlet_sheets from authenticated;

-- ---------------------------------------------------------------------------------------------
-- The Google account, for HQ and the sync (service role only).
-- ---------------------------------------------------------------------------------------------
create function public.google_account_save(p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old text;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'Only Counter HQ connects Google.' using errcode = '42501';
  end if;
  select email into v_old from private.google_account;
  -- Another account can't reach the old one's files: start the folders and sheets again.
  if v_old is not null and lower(v_old) <> lower(p ->> 'email') then
    delete from public.org_sheets where true;
    delete from public.outlet_sheets where true;
  end if;
  insert into private.google_account (id, email, client_id, client_secret, refresh_token, root_folder_id)
  values (true, p ->> 'email', p ->> 'clientId', p ->> 'clientSecret', p ->> 'refreshToken',
          case when lower(v_old) = lower(p ->> 'email')
               then (select root_folder_id from private.google_account) end)
  on conflict (id) do update set
    email = excluded.email, client_id = excluded.client_id, client_secret = excluded.client_secret,
    refresh_token = excluded.refresh_token, root_folder_id = excluded.root_folder_id,
    connected_at = now();
end;
$$;

create function public.google_account_get()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'Server only.' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object('email', email, 'clientId', client_id, 'clientSecret', client_secret,
                              'refreshToken', refresh_token, 'rootFolderId', root_folder_id,
                              'connectedAt', connected_at)
    from private.google_account
  );
end;
$$;

create function public.google_account_set_root(p_folder text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'Server only.' using errcode = '42501';
  end if;
  update private.google_account set root_folder_id = p_folder where id;
end;
$$;

-- Disconnecting keeps the folders and sheets: connecting the same account again carries on.
create function public.google_account_forget()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'Only Counter HQ disconnects Google.' using errcode = '42501';
  end if;
  delete from private.google_account where id;
end;
$$;

revoke all on function public.google_account_save, public.google_account_get,
  public.google_account_set_root, public.google_account_forget from public, anon, authenticated;
grant execute on function public.google_account_save, public.google_account_get,
  public.google_account_set_root, public.google_account_forget to service_role;

-- ---------------------------------------------------------------------------------------------
-- Which outlets to write. p_org null: the hourly run (service role), outlets not tried in 50
-- minutes, ones without a sheet first. p_org given: "Update now" for one café (its owner, at most
-- once a minute, or HQ). Locked cafés get nothing: the sheet is part of the back office.
-- ---------------------------------------------------------------------------------------------
create function public.sheet_jobs(p_limit int default 25, p_org uuid default null)
returns table (
  org_id uuid, org_name text, customer_code text, outlet_id uuid, outlet_name text,
  outlet_code text, spreadsheet_id text, folder_id text, shared_with text[], owner_emails text[]
)
language plpgsql
stable
security definer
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
  select o.org_id, g.name, g.customer_code, o.id, o.name, o.code, s.spreadsheet_id, f.folder_id,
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
  where o.is_active
    and (case when p_org is null
              then private.subscription_state(o.org_id) ->> 'state' is distinct from 'locked'
                   and (s.spreadsheet_id is null or s.last_attempt_at is null
                        or s.last_attempt_at < now() - interval '50 minutes')
              else o.org_id = p_org end)
  order by s.spreadsheet_id is not null, s.last_attempt_at nulls first, g.name, o.name
  limit greatest(1, least(p_limit, 100));
end;
$$;

revoke all on function public.sheet_jobs from public, anon;
grant execute on function public.sheet_jobs to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- What goes into one outlet's sheet: last month and this month so far, plus stock as it is now.
-- Amounts in paise. The owner, or the service role.
-- ---------------------------------------------------------------------------------------------
create function public.outlet_sheet_export(p_outlet uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_outlet public.outlets;
  v_org public.orgs;
  v_to date;
  v_from date;
begin
  select * into v_outlet from public.outlets where id = p_outlet;
  if v_outlet.id is null
     or ((select auth.role()) is distinct from 'service_role'
         and not private.has_org_role(v_outlet.org_id, array['owner']::public.app_role[])) then
    raise exception 'Only the owner can export to a sheet.' using errcode = '42501';
  end if;
  select * into v_org from public.orgs where id = v_outlet.org_id;
  v_to := ((now() at time zone 'Asia/Kolkata') - make_interval(hours => v_org.day_close_hour))::date;
  v_from := (date_trunc('month', v_to) - interval '1 month')::date;

  return jsonb_build_object(
    'orgName', v_org.name,
    'outletName', v_outlet.name,
    'outletCode', v_outlet.code,
    'from', v_from,
    'to', v_to,
    'days', coalesce((
      select jsonb_agg(d order by d ->> 'day' desc)
      from (
        select jsonb_build_object(
          'day', x.day::date,
          'bills', coalesce(b.bills, 0), 'salesPaise', coalesce(b.sales, 0),
          'cashPaise', coalesce(pm.cash, 0), 'upiPaise', coalesce(pm.upi, 0), 'cardPaise', coalesce(pm.card, 0),
          'duePaise', coalesce(pm.due, 0), 'advancePaise', coalesce(pm.adv, 0),
          'duesReceivedPaise', coalesce(rc.dues, 0),
          'discountPaise', coalesce(b.disc, 0), 'taxPaise', coalesce(b.tax, 0),
          'voids', coalesce(b.voids, 0), 'voidPaise', coalesce(b.void_paise, 0),
          'expensesPaise', coalesce(ex.amount, 0)
        ) as d
        from generate_series(v_from, v_to, interval '1 day') as x(day)
        left join lateral (
          select count(*) filter (where status = 'paid') as bills,
                 sum(total_paise) filter (where status = 'paid') as sales,
                 sum(discount_paise) filter (where status = 'paid') as disc,
                 sum(cgst_paise + sgst_paise) filter (where status = 'paid') as tax,
                 count(*) filter (where status = 'void') as voids,
                 sum(total_paise) filter (where status = 'void') as void_paise
          from public.orders where outlet_id = p_outlet and business_date = x.day::date
        ) b on true
        left join lateral (
          select sum(p.amount_paise) filter (where p.mode::text = 'cash') as cash,
                 sum(p.amount_paise) filter (where p.mode::text = 'upi') as upi,
                 sum(p.amount_paise) filter (where p.mode::text = 'card') as card,
                 sum(p.amount_paise) filter (where p.mode::text = 'due') as due,
                 sum(p.amount_paise) filter (where p.mode::text = 'advance') as adv
          from public.payments p join public.orders od on od.id = p.order_id
          where od.outlet_id = p_outlet and od.business_date = x.day::date and od.status = 'paid'
        ) pm on true
        left join lateral (
          select sum(amount_paise) filter (where kind = 'due') as dues
          from public.customer_receipts where outlet_id = p_outlet and business_date = x.day::date
        ) rc on true
        left join lateral (
          select sum(amount_paise) as amount from public.expenses
          where outlet_id = p_outlet and spent_on = x.day::date and deleted_at is null
        ) ex on true
        where b.bills > 0 or b.voids > 0 or ex.amount is not null or rc.dues is not null
      ) days
    ), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', x.business_date, 'item', x.name, 'size', x.variant_name, 'qty', x.qty, 'netPaise', x.net
      ) order by x.business_date desc, x.net desc, x.name)
      from (
        select od.business_date, i.name, i.variant_name, sum(i.qty) as qty,
               sum(i.line_total_paise - i.discount_paise) as net
        from public.order_items i
        join public.orders od on od.id = i.order_id and od.status = 'paid'
        where od.outlet_id = p_outlet and od.business_date between v_from and v_to
        group by od.business_date, i.name, i.variant_name
        limit 20000
      ) x
    ), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', x.business_date, 'category', x.category, 'bills', x.bills, 'qty', x.qty, 'netPaise', x.net
      ) order by x.business_date desc, x.net desc, x.category)
      from (
        select od.business_date, coalesce(c.name, 'Other') as category,
               count(distinct od.id) as bills, sum(i.qty) as qty,
               sum(i.line_total_paise - i.discount_paise) as net
        from public.order_items i
        join public.orders od on od.id = i.order_id and od.status = 'paid'
        left join public.items it on it.id = i.item_id
        left join public.categories c on c.id = it.category_id
        where od.outlet_id = p_outlet and od.business_date between v_from and v_to
        group by od.business_date, coalesce(c.name, 'Other')
      ) x
    ), '[]'::jsonb),
    'closes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', s.business_date, 'counter', s.device_code, 'openedBy', s.opened_by_name,
        'closedBy', s.closed_by_name, 'closedAt', s.closed_at,
        'openingPaise', s.opening_cash_paise, 'openingCount', s.opening_count,
        'closingCount', s.closing_count,
        'expectedPaise', s.expected_cash_paise, 'countedPaise', s.counted_cash_paise,
        'expectedUpiPaise', s.expected_upi_paise, 'countedUpiPaise', s.counted_upi_paise,
        'expectedCardPaise', s.expected_card_paise, 'countedCardPaise', s.counted_card_paise
      ) order by s.business_date, s.opened_at)
      from public.shift_summaries s
      where s.outlet_id = p_outlet and s.business_date between v_from and v_to
    ), '[]'::jsonb),
    'stock', coalesce((
      select jsonb_agg(jsonb_build_object(
        'material', sl.name, 'unit', sl.unit, 'qty', sl.qty, 'lowAt', sl.low_stock_at,
        'valuePaise', sl.value_paise, 'isLow', sl.is_low and sl.low_stock_at > 0
      ) order by sl.name)
      from public.stock_levels sl where sl.outlet_id = p_outlet
    ), '[]'::jsonb),
    'expenses', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', e.spent_on, 'category', e.category, 'amountPaise', e.amount_paise,
        'paidVia', e.paid_via, 'vendor', e.vendor, 'note', e.note
      ) order by e.spent_on desc, e.created_at desc)
      from public.expenses e
      where e.outlet_id = p_outlet and e.spent_on between v_from and v_to and e.deleted_at is null
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.outlet_sheet_export from public, anon;
grant execute on function public.outlet_sheet_export to authenticated, service_role;
