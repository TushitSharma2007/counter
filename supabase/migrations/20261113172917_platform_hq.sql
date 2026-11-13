-- Counter HQ: the console the software's seller runs on their own PC to sign up cafés, give each
-- one a customer ID and track its subscription. HQ talks to the database with the secret key
-- (service_role) from a local server; every hq_* function here is callable by service_role only.
--
-- Subscriptions are periods with a custom price per café. Once the last period ends, the café
-- gets grace_days of grace; after that its back office locks, but billing keeps working.

-- Customer IDs: C-1001, C-1002, ... shown in HQ and given to the café.
create sequence public.org_customer_code_seq start 1001;
alter table public.orgs add column customer_code text unique;
update public.orgs o set customer_code = 'C-' || nextval('public.org_customer_code_seq')
from (select id from public.orgs order by created_at, id) ordered
where o.id = ordered.id;
alter table public.orgs
  alter column customer_code set default 'C-' || nextval('public.org_customer_code_seq'),
  alter column customer_code set not null;

alter table public.orgs
  add column grace_days smallint not null default 7 check (grace_days between 0 and 60);

-- Owners edit their business details only: not the plan, modules, customer ID or grace.
revoke update on public.orgs from authenticated;
grant update (name, gst_scheme, gstin, prices_include_tax, day_close_hour) on public.orgs to authenticated;

create table public.subscription_periods (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs (id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  -- Agreed price for this period (0 for a free trial).
  amount_paise bigint not null check (amount_paise >= 0),
  paid_on date,
  method text check (method in ('upi', 'bank', 'cash', 'card', 'cheque', 'other')),
  reference text check (length(reference) <= 120),
  note text check (length(note) <= 500),
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on),
  check ((paid_on is null) = (method is null))
);

create index subscription_periods_org_id_idx on public.subscription_periods (org_id);
create index subscription_periods_created_at_idx on public.subscription_periods (created_at);

revoke all on public.subscription_periods from anon;
revoke insert, update, delete on public.subscription_periods from authenticated;
alter table public.subscription_periods enable row level security;

create policy "owners read their subscription" on public.subscription_periods
  for select to authenticated using (private.has_org_role(org_id, '{owner}'));

-- ---------------------------------------------------------------------------------------------
-- Subscription state: none (never set up) | active | grace | locked. Dates are Indian dates.
-- ---------------------------------------------------------------------------------------------

create function private.subscription_state(p_org uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with s as (
    select max(p.ends_on) as ends_on, o.grace_days,
           (now() at time zone 'Asia/Kolkata')::date as today
    from public.orgs o
    left join public.subscription_periods p on p.org_id = o.id
    where o.id = p_org
    group by o.id, o.grace_days
  )
  select jsonb_build_object(
    'state', case
      when s.ends_on is null then 'none'
      when s.today <= s.ends_on then 'active'
      when s.today <= s.ends_on + s.grace_days then 'grace'
      else 'locked'
    end,
    'endsOn', s.ends_on,
    'graceUntil', s.ends_on + s.grace_days,
    'daysLeft', s.ends_on - s.today
  )
  from s;
$$;

revoke all on function private.subscription_state from public, anon, authenticated;

-- For the POS: members see where their business's subscription stands.
create function public.my_subscription(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_org_member(p_org) then
    raise exception 'Not a member of this business.' using errcode = '42501';
  end if;
  return private.subscription_state(p_org);
end;
$$;

grant execute on function public.my_subscription to authenticated;

-- ---------------------------------------------------------------------------------------------
-- HQ functions (service_role only).
-- ---------------------------------------------------------------------------------------------

create function public.hq_list_cafes()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(row order by row ->> 'customerCode' desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', o.id,
      'customerCode', o.customer_code,
      'name', o.name,
      'createdAt', o.created_at,
      'modules', o.modules,
      'owner', (
        select jsonb_build_object('name', pr.full_name, 'email', u.email, 'phone', pr.phone)
        from public.memberships m
        join public.profiles pr on pr.id = m.user_id
        join auth.users u on u.id = m.user_id
        where m.org_id = o.id and m.role = 'owner' and m.is_active
        order by m.created_at limit 1
      ),
      'outlets', (select count(*) from public.outlets x where x.org_id = o.id and x.is_active),
      'tablets', (select count(*) from public.devices d
                  where d.org_id = o.id and d.kind = 'counter' and d.revoked_at is null),
      'bills30', (select count(*) from public.orders b
                  where b.org_id = o.id and b.created_at > now() - interval '30 days'),
      'lastBillAt', (select max(b.created_at) from public.orders b where b.org_id = o.id),
      'unpaidPaise', (select coalesce(sum(p.amount_paise), 0) from public.subscription_periods p
                      where p.org_id = o.id and p.paid_on is null),
      'subscription', private.subscription_state(o.id)
    ) as row
    from public.orgs o
  ) cafes;
$$;

create function public.hq_cafe(p_org uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', o.id,
    'customerCode', o.customer_code,
    'name', o.name,
    'slug', o.slug,
    'createdAt', o.created_at,
    'modules', o.modules,
    'gstScheme', o.gst_scheme,
    'gstin', o.gstin,
    'graceDays', o.grace_days,
    'subscription', private.subscription_state(o.id),
    'outlets', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'name', x.name, 'code', x.code, 'city', x.city, 'upiVpa', x.upi_vpa,
        'isActive', x.is_active,
        'tablets', (select count(*) from public.devices d
                    where d.outlet_id = x.id and d.kind = 'counter' and d.revoked_at is null),
        'bills30', (select count(*) from public.orders b
                    where b.outlet_id = x.id and b.created_at > now() - interval '30 days')
      ) order by x.created_at)
      from public.outlets x where x.org_id = o.id
    ), '[]'::jsonb),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
        'membershipId', m.id, 'userId', m.user_id, 'name', pr.full_name, 'role', m.role,
        'phone', pr.phone, 'isActive', m.is_active,
        -- PIN-only staff have an @staff.invalid address that nobody reads.
        'email', case when u.email like '%@staff.invalid' then null else u.email end,
        'lastSignInAt', u.last_sign_in_at
      ) order by m.role, pr.full_name)
      from public.memberships m
      join public.profiles pr on pr.id = m.user_id
      join auth.users u on u.id = m.user_id
      where m.org_id = o.id
    ), '[]'::jsonb),
    'periods', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'startsOn', p.starts_on, 'endsOn', p.ends_on, 'amountPaise', p.amount_paise,
        'paidOn', p.paid_on, 'method', p.method, 'reference', p.reference, 'note', p.note
      ) order by p.starts_on desc, p.created_at desc)
      from public.subscription_periods p where p.org_id = o.id
    ), '[]'::jsonb)
  )
  from public.orgs o
  where o.id = p_org;
$$;

-- p: { name, ownerUserId, ownerName, ownerPhone?, gstScheme, gstin?, modules[],
--      outlets: [{ name, code, city?, upiVpa? }], period: { startsOn, endsOn, amountPaise,
--      paidOn?, method?, reference?, note? } }
-- One transaction: the business, its outlets, the owner's membership and the first period.
create function public.hq_create_cafe(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org public.orgs;
  v_outlet jsonb;
  v_base text;
begin
  if jsonb_array_length(coalesce(p -> 'outlets', '[]')) = 0 then
    raise exception 'Add at least one outlet.' using errcode = '22023';
  end if;
  if exists (select 1 from public.memberships where user_id = (p ->> 'ownerUserId')::uuid) then
    raise exception 'That email already belongs to another business.' using errcode = '23505';
  end if;

  v_base := trim(both '-' from regexp_replace(lower(p ->> 'name'), '[^a-z0-9]+', '-', 'g'));
  insert into public.orgs (name, slug, gst_scheme, gstin, modules)
  values (
    trim(p ->> 'name'),
    -- Placeholder until the row has its customer code.
    'new-' || replace(gen_random_uuid()::text, '-', ''),
    coalesce(p ->> 'gstScheme', 'regular'),
    nullif(upper(trim(coalesce(p ->> 'gstin', ''))), ''),
    array(select jsonb_array_elements_text(coalesce(p -> 'modules', '["pos"]')))
  )
  returning * into v_org;

  -- Unique by construction: the customer code's number goes on the end (demo-coffee-co-1004).
  update public.orgs
  set slug = left(coalesce(nullif(v_base, ''), 'cafe'), 50) || '-' || substr(v_org.customer_code, 3)
  where id = v_org.id
  returning * into v_org;

  for v_outlet in select * from jsonb_array_elements(p -> 'outlets') loop
    insert into public.outlets (org_id, name, code, city, upi_vpa)
    values (v_org.id, trim(v_outlet ->> 'name'), upper(trim(v_outlet ->> 'code')),
            nullif(trim(coalesce(v_outlet ->> 'city', '')), ''),
            nullif(trim(coalesce(v_outlet ->> 'upiVpa', '')), ''));
  end loop;

  insert into public.profiles (id, full_name, phone)
  values ((p ->> 'ownerUserId')::uuid, trim(p ->> 'ownerName'), nullif(p ->> 'ownerPhone', ''))
  on conflict (id) do update set full_name = excluded.full_name,
                                 phone = coalesce(excluded.phone, public.profiles.phone);
  insert into public.memberships (org_id, user_id, role)
  values (v_org.id, (p ->> 'ownerUserId')::uuid, 'owner');

  perform public.hq_save_period(jsonb_set(p -> 'period', '{orgId}', to_jsonb(v_org.id)));

  return jsonb_build_object('id', v_org.id, 'customerCode', v_org.customer_code);
end;
$$;

-- p: { id?, orgId, startsOn, endsOn, amountPaise, paidOn?, method?, reference?, note? }
create function public.hq_save_period(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p ->> 'id' is null then
    insert into public.subscription_periods (org_id, starts_on, ends_on, amount_paise, paid_on,
                                             method, reference, note)
    values ((p ->> 'orgId')::uuid, (p ->> 'startsOn')::date, (p ->> 'endsOn')::date,
            (p ->> 'amountPaise')::bigint, (p ->> 'paidOn')::date, p ->> 'method',
            nullif(trim(coalesce(p ->> 'reference', '')), ''), nullif(trim(coalesce(p ->> 'note', '')), ''))
    returning id into v_id;
  else
    update public.subscription_periods set
      starts_on = (p ->> 'startsOn')::date,
      ends_on = (p ->> 'endsOn')::date,
      amount_paise = (p ->> 'amountPaise')::bigint,
      paid_on = (p ->> 'paidOn')::date,
      method = p ->> 'method',
      reference = nullif(trim(coalesce(p ->> 'reference', '')), ''),
      note = nullif(trim(coalesce(p ->> 'note', '')), '')
    where id = (p ->> 'id')::uuid and org_id = (p ->> 'orgId')::uuid
    returning id into v_id;
    if v_id is null then
      raise exception 'No such period.' using errcode = '22023';
    end if;
  end if;
  return v_id;
end;
$$;

create function public.hq_delete_period(p_org uuid, p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.subscription_periods where id = p_id and org_id = p_org;
$$;

-- p: { id, name, gstScheme, gstin?, modules[], graceDays }
create function public.hq_update_cafe(p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.orgs set
    name = trim(p ->> 'name'),
    gst_scheme = p ->> 'gstScheme',
    gstin = nullif(upper(trim(coalesce(p ->> 'gstin', ''))), ''),
    modules = array(select jsonb_array_elements_text(p -> 'modules')),
    grace_days = (p ->> 'graceDays')::smallint
  where id = (p ->> 'id')::uuid;
  if not found then
    raise exception 'No such business.' using errcode = '22023';
  end if;
end;
$$;

-- p: { orgId, name, code, city?, upiVpa? }
create function public.hq_add_outlet(p jsonb)
returns uuid
language sql
security definer
set search_path = ''
as $$
  insert into public.outlets (org_id, name, code, city, upi_vpa)
  values ((p ->> 'orgId')::uuid, trim(p ->> 'name'), upper(trim(p ->> 'code')),
          nullif(trim(coalesce(p ->> 'city', '')), ''), nullif(trim(coalesce(p ->> 'upiVpa', '')), ''))
  returning id;
$$;

-- Owner of a business, by user id, so HQ can make them a fresh set-password link.
create function public.hq_owner(p_org uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('userId', u.id, 'email', u.email, 'name', pr.full_name, 'phone', pr.phone)
  from public.memberships m
  join auth.users u on u.id = m.user_id
  join public.profiles pr on pr.id = m.user_id
  where m.org_id = p_org and m.role = 'owner' and m.is_active
  order by m.created_at
  limit 1;
$$;

revoke all on function public.hq_list_cafes, public.hq_cafe, public.hq_create_cafe,
  public.hq_save_period, public.hq_delete_period, public.hq_update_cafe, public.hq_add_outlet,
  public.hq_owner
  from public, anon, authenticated;
grant execute on function public.hq_list_cafes, public.hq_cafe, public.hq_create_cafe,
  public.hq_save_period, public.hq_delete_period, public.hq_update_cafe, public.hq_add_outlet,
  public.hq_owner
  to service_role;
grant usage, select on sequence public.org_customer_code_seq to service_role;
