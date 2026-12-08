-- Daily summary (docs/PARITY_PLAN.md §8): once a day each café's owner gets the day's numbers by
-- Telegram and email: sales by outlet, payment mix, day close per counter, top items, voids,
-- discounts, expenses and low stock.
--
-- * summary_settings: the hour it goes out (local time). Evening hours send that day's sales;
--   morning hours send the day before (packages/notify/src/schedule.ts).
-- * summary_recipients: Telegram chats (added only by the bot, after the owner opens a one-time
--   link) and email addresses (typed by the owner). At most 5 of each per café.
-- * summary_sends: what went where, one row per recipient per day, so a summary is never sent
--   twice however often the scheduler runs.
-- * daily_summary(org, day): the numbers, for the sender (service role) and for the owner's
--   preview in the app.
-- The sender is the daily-summary edge function, woken hourly by a GitHub Action. Back-office
-- screens lock when a subscription ends, and so does the summary.

-- ---------------------------------------------------------------------------------------------
-- Settings and recipients
-- ---------------------------------------------------------------------------------------------

create table public.summary_settings (
  org_id uuid primary key references public.orgs (id) on delete cascade,
  send_hour smallint not null default 23 check (send_hour between 0 and 23),
  updated_at timestamptz not null default now()
);

alter table public.summary_settings enable row level security;
create policy "owners read the summary settings" on public.summary_settings
  for select to authenticated using (private.has_org_role(org_id, array['owner']::public.app_role[]));
create policy "owners set the summary settings" on public.summary_settings
  for insert to authenticated with check (private.has_org_role(org_id, array['owner']::public.app_role[]));
create policy "owners change the summary settings" on public.summary_settings
  for update to authenticated
  using (private.has_org_role(org_id, array['owner']::public.app_role[]))
  with check (private.has_org_role(org_id, array['owner']::public.app_role[]));
revoke all on public.summary_settings from anon;

create table public.summary_recipients (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs (id) on delete cascade,
  channel text not null check (channel in ('telegram', 'email')),
  -- A Telegram chat id, or an email address (kept lower-case).
  address text not null,
  -- Telegram: the chat's name, so the owner can tell chats apart.
  label text check (length(label) <= 120),
  added_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (org_id, channel, address),
  check (channel <> 'email' or (address ~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' and length(address) <= 254)),
  check (channel <> 'telegram' or address ~ '^-?[0-9]{1,20}$')
);
create index summary_recipients_org_id_idx on public.summary_recipients (org_id);

alter table public.summary_recipients enable row level security;
create policy "owners read summary recipients" on public.summary_recipients
  for select to authenticated using (private.has_org_role(org_id, array['owner']::public.app_role[]));
-- Owners type email addresses; Telegram chats are added only by the bot (service role).
create policy "owners add email recipients" on public.summary_recipients
  for insert to authenticated
  with check (channel = 'email' and added_by = (select auth.uid())
              and private.has_org_role(org_id, array['owner']::public.app_role[]));
create policy "owners remove summary recipients" on public.summary_recipients
  for delete to authenticated using (private.has_org_role(org_id, array['owner']::public.app_role[]));
revoke all on public.summary_recipients from anon;
revoke update on public.summary_recipients from authenticated;

create function private.limit_summary_recipients()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.address := lower(trim(new.address));
  if (select count(*) from public.summary_recipients r
      where r.org_id = new.org_id and r.channel = new.channel) >= 5 then
    raise exception 'At most 5 % recipients', new.channel using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.limit_summary_recipients from public, anon, authenticated;
create trigger summary_recipients_limit before insert on public.summary_recipients
  for each row execute function private.limit_summary_recipients();

do $$
declare
  t text;
begin
  foreach t in array array['summary_settings', 'summary_recipients'] loop
    execute format(
      'create trigger %I before insert or update or delete on public.%I
         for each row execute function private.guard_back_office()',
      t || '_back_office_lock', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Telegram: the owner opens t.me/<bot>?start=<code>; the bot claims the code for that chat.
-- ---------------------------------------------------------------------------------------------

create table public.telegram_links (
  code text primary key,
  org_id uuid not null references public.orgs (id) on delete cascade,
  created_by uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz
);
create index telegram_links_org_id_idx on public.telegram_links (org_id);
alter table public.telegram_links enable row level security;
-- No policies: only the two functions below touch it.
revoke all on public.telegram_links from anon, authenticated;

/** A one-time code (10 minutes) for connecting a Telegram chat. Owners only. */
create function public.create_telegram_link(p_org uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := encode(extensions.gen_random_bytes(12), 'hex');
begin
  if not private.has_org_role(p_org, array['owner']::public.app_role[]) then
    raise exception 'Only the owner can connect Telegram' using errcode = '42501';
  end if;
  perform private.guard_back_office_row(p_org, p_org);
  delete from public.telegram_links where org_id = p_org and (expires_at < now() or used_at is not null);
  if (select count(*) from public.telegram_links where org_id = p_org) >= 10 then
    raise exception 'Too many open links; try again in a few minutes' using errcode = '54000';
  end if;
  insert into public.telegram_links (code, org_id, created_by, expires_at)
  values (v_code, p_org, (select auth.uid()), now() + interval '10 minutes');
  return v_code;
end;
$$;
revoke all on function public.create_telegram_link from public, anon;
grant execute on function public.create_telegram_link to authenticated;

/**
 * The bot, for a chat that sent /start <code>: spends the code and adds the chat. Returns the
 * café's name, or null when the code is unknown, used or old. Service role only.
 */
create function public.claim_telegram_link(p_code text, p_chat text, p_label text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  update public.telegram_links set used_at = now()
  where code = p_code and used_at is null and expires_at > now()
  returning org_id into v_org;
  if v_org is null then
    return null;
  end if;
  insert into public.summary_recipients (org_id, channel, address, label, added_by)
  values (v_org, 'telegram', p_chat, left(nullif(trim(p_label), ''), 120), null)
  on conflict (org_id, channel, address) do update set label = excluded.label;
  return (select name from public.orgs where id = v_org);
end;
$$;
revoke all on function public.claim_telegram_link from public, anon, authenticated;
grant execute on function public.claim_telegram_link to service_role;

-- ---------------------------------------------------------------------------------------------
-- What went where
-- ---------------------------------------------------------------------------------------------

create table public.summary_sends (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs (id) on delete cascade,
  business_date date not null,
  recipient_id uuid references public.summary_recipients (id) on delete set null,
  channel text not null check (channel in ('telegram', 'email')),
  status text not null check (status in ('sending', 'sent', 'failed', 'skipped')),
  error text check (length(error) <= 300),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (org_id, business_date, recipient_id)
);
create index summary_sends_org_id_created_at_idx on public.summary_sends (org_id, created_at desc);
create index summary_sends_recipient_id_idx on public.summary_sends (recipient_id);

alter table public.summary_sends enable row level security;
create policy "owners read what was sent" on public.summary_sends
  for select to authenticated using (private.has_org_role(org_id, array['owner']::public.app_role[]));
revoke all on public.summary_sends from anon;
revoke insert, update, delete on public.summary_sends from authenticated;

-- ---------------------------------------------------------------------------------------------
-- The numbers
-- ---------------------------------------------------------------------------------------------

create function public.daily_summary(p_org uuid, p_day date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org public.orgs;
begin
  if (select auth.role()) is distinct from 'service_role'
     and not private.has_org_role(p_org, array['owner']::public.app_role[]) then
    raise exception 'Only the owner reads the daily summary' using errcode = '42501';
  end if;
  select * into v_org from public.orgs where id = p_org;
  if v_org.id is null then
    raise exception 'No such business' using errcode = 'P0002';
  end if;

  return (
    with bills as (
      select o.* from public.orders o where o.org_id = p_org and o.business_date = p_day
    ),
    paid as (select * from bills where status = 'paid'),
    drawers as (
      select s.*, x.name as outlet_name
      from public.shift_summaries s join public.outlets x on x.id = s.outlet_id
      where s.org_id = p_org and s.business_date = p_day
    )
    select jsonb_build_object(
      'orgName', v_org.name,
      'day', p_day,
      'salesPaise', (select coalesce(sum(total_paise), 0) from paid),
      'bills', (select count(*) from paid),
      'lastWeekSalesPaise', (
        select coalesce(sum(o.total_paise), 0) from public.orders o
        where o.org_id = p_org and o.business_date = p_day - 7 and o.status = 'paid'),
      'voids', (select count(*) from bills where status = 'void'),
      'voidPaise', (select coalesce(sum(total_paise), 0) from bills where status = 'void'),
      'discountPaise', (select coalesce(sum(discount_paise), 0) from paid),
      'payments', (
        select jsonb_build_object(
          'cash', coalesce(sum(p.amount_paise) filter (where p.mode::text = 'cash'), 0),
          'upi', coalesce(sum(p.amount_paise) filter (where p.mode::text = 'upi'), 0),
          'card', coalesce(sum(p.amount_paise) filter (where p.mode::text = 'card'), 0),
          'due', coalesce(sum(p.amount_paise) filter (where p.mode::text = 'due'), 0),
          'advance', coalesce(sum(p.amount_paise) filter (where p.mode::text = 'advance'), 0))
        from public.payments p join paid on paid.id = p.order_id),
      'duesReceivedPaise', (
        select coalesce(sum(r.amount_paise), 0) from public.customer_receipts r
        where r.org_id = p_org and r.business_date = p_day and r.kind = 'due'),
      'expensesPaise', (
        select coalesce(sum(e.amount_paise), 0) from public.expenses e
        where e.org_id = p_org and e.spent_on = p_day and e.deleted_at is null),
      'outlets', coalesce((
        select jsonb_agg(jsonb_build_object(
          'name', x.name, 'salesPaise', coalesce(s.sales, 0), 'bills', coalesce(s.bills, 0))
          order by coalesce(s.sales, 0) desc, x.name)
        from public.outlets x
        left join (select outlet_id, sum(total_paise) as sales, count(*) as bills
                   from paid group by outlet_id) s on s.outlet_id = x.id
        where x.org_id = p_org and x.is_active), '[]'::jsonb),
      'topItems', coalesce((
        select jsonb_agg(jsonb_build_object('name', t.name, 'qty', t.qty, 'salesPaise', t.sales)
                         order by t.sales desc, t.name)
        from (
          select i.name, sum(i.qty)::int as qty, sum(i.line_total_paise) as sales
          from public.order_items i join paid on paid.id = i.order_id
          group by i.name order by sales desc, i.name limit 5
        ) t), '[]'::jsonb),
      'drawers', coalesce((
        select jsonb_agg(jsonb_build_object(
          'outletName', d.outlet_name, 'deviceCode', d.device_code,
          'closed', d.closed_at is not null,
          'cashDifferencePaise', case when d.closed_at is null then null
                                      else d.counted_cash_paise - d.expected_cash_paise end,
          'upiDifferencePaise', d.counted_upi_paise - d.expected_upi_paise,
          'cardDifferencePaise', d.counted_card_paise - d.expected_card_paise)
          order by d.outlet_name, d.device_code)
        from drawers d), '[]'::jsonb),
      'lowStock', coalesce((
        select jsonb_agg(jsonb_build_object(
          'outletName', l.outlet_name, 'name', l.name, 'qty', l.qty, 'unit', l.unit)
          order by l.outlet_name, l.name)
        from (
          select * from public.stock_levels s
          where s.org_id = p_org and s.is_low and s.low_stock_at > 0
            and 'inventory' = any (v_org.modules)
          order by s.outlet_name, s.name limit 15
        ) l), '[]'::jsonb)
    )
  );
end;
$$;
revoke all on function public.daily_summary from public, anon;
grant execute on function public.daily_summary to authenticated, service_role;

/** For the sender: every café with somewhere to send to, its hour, and whether it's locked. */
create function public.summary_due_orgs()
returns table (org_id uuid, org_name text, send_hour smallint, day_close_hour smallint, locked boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.name, coalesce(s.send_hour, 23::smallint), o.day_close_hour,
         private.subscription_state(o.id) ->> 'state' = 'locked'
  from public.orgs o
  left join public.summary_settings s on s.org_id = o.id
  where exists (select 1 from public.summary_recipients r where r.org_id = o.id);
$$;
revoke all on function public.summary_due_orgs from public, anon, authenticated;
grant execute on function public.summary_due_orgs to service_role;
