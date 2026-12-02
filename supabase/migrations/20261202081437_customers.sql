-- Customers (CLAUDE.md §5 item 10): who comes back, how often, what they spend. Built from the
-- phone numbers on bills; a name and a note can be kept for each number.
--
-- Phone lists are private: owners and managers see the list; anyone billing can look up the one
-- number they typed (to greet a regular), never browse.
--
-- Groups: new = first visit in the last 30 days; regular = 3+ visits in the last 60 days;
-- lapsed = no visit for 45 days; occasional = everyone else.

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs (id) on delete cascade,
  phone text not null check (phone ~ '^[6-9][0-9]{9}$'),
  name text check (length(trim(name)) between 1 and 80),
  note text check (length(note) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, phone)
);
create index customers_org_id_idx on public.customers (org_id);
create index customers_created_at_idx on public.customers (created_at);

create trigger customers_touch before update on public.customers
  for each row execute function private.touch_updated_at();

revoke all on public.customers from anon;
revoke delete on public.customers from authenticated;
alter table public.customers enable row level security;

create policy "owners and managers read customers" on public.customers
  for select to authenticated using (private.has_org_role(org_id, '{owner,manager}'));
create policy "owners and managers add customers" on public.customers
  for insert to authenticated with check (private.has_org_role(org_id, '{owner,manager}'));
create policy "owners and managers edit customers" on public.customers
  for update to authenticated using (private.has_org_role(org_id, '{owner,manager}'))
  with check (private.has_org_role(org_id, '{owner,manager}'));

-- The customer list, with visits and spend. security invoker: a manager counts bills at their
-- outlets only. p_segment: null | 'new' | 'regular' | 'lapsed' | 'occasional'.
create function public.customer_list(
  p_org uuid,
  p_search text default null,
  p_segment text default null,
  p_limit int default 100,
  p_offset int default 0
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with today as (select (now() at time zone 'Asia/Kolkata')::date as d),
  visits as (
    select o.customer_phone as phone,
           count(*) as visits,
           sum(o.total_paise)::bigint as spend,
           min(o.business_date) as first_visit,
           max(o.business_date) as last_visit,
           count(*) filter (where o.business_date > (select d from today) - 60) as recent
    from public.orders o
    where o.org_id = p_org and o.status = 'paid' and o.customer_phone is not null
    group by o.customer_phone
  ),
  rows as (
    select v.*, c.name, c.note,
           case
             when v.first_visit > (select d from today) - 30 then 'new'
             when v.last_visit < (select d from today) - 45 then 'lapsed'
             when v.recent >= 3 then 'regular'
             else 'occasional'
           end as segment
    from visits v
    left join public.customers c on c.org_id = p_org and c.phone = v.phone
    where p_search is null or p_search = ''
       or v.phone like '%' || regexp_replace(p_search, '\D', '', 'g') || '%'
          and regexp_replace(p_search, '\D', '', 'g') <> ''
       or c.name ilike '%' || p_search || '%'
  )
  select jsonb_build_object(
    'total', (select count(*) from rows where p_segment is null or segment = p_segment),
    'segments', (select jsonb_object_agg(segment, n) from (select segment, count(*) as n from rows group by segment) s),
    'customers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'phone', r.phone, 'name', r.name, 'note', r.note, 'visits', r.visits, 'spendPaise', r.spend,
        'firstVisit', r.first_visit, 'lastVisit', r.last_visit, 'segment', r.segment
      ) order by r.last_visit desc, r.spend desc)
      from (
        select * from rows where p_segment is null or segment = p_segment
        order by last_visit desc, spend desc
        limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0)
      ) r
    ), '[]'::jsonb)
  );
$$;

grant execute on function public.customer_list to authenticated;

-- At the counter: the one number typed. Any member of the business may ask; nothing else shows.
create function public.customer_lookup(p_org uuid, p_phone text)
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
  if p_phone !~ '^[6-9][0-9]{9}$' then
    return null;
  end if;
  return (
    select jsonb_build_object(
      'name', (select name from public.customers where org_id = p_org and phone = p_phone),
      'visits', count(*),
      'lastVisit', max(business_date)
    )
    from public.orders
    where org_id = p_org and customer_phone = p_phone and status = 'paid'
  );
end;
$$;

grant execute on function public.customer_lookup to authenticated;
