-- Customer feedback: one rating per bill, from the QR on the receipt or the link on WhatsApp.
-- The bill's id (a UUIDv7 made on the device, never shown otherwise) is the key to rate it.

alter table public.outlets add column feedback_enabled boolean not null default true;
comment on column public.outlets.feedback_enabled is
  'Receipts ask "How was it?" with a QR to rate the visit.';

create table public.feedback (
  order_id uuid primary key references public.orders (id) on delete cascade,
  org_id uuid not null,
  outlet_id uuid not null,
  rating smallint not null check (rating between 1 and 5),
  comment text check (length(comment) between 1 and 500),
  created_at timestamptz not null default now(),
  foreign key (outlet_id, org_id) references public.outlets (id, org_id) on delete cascade
);
create index feedback_org_id_idx on public.feedback (org_id);
create index feedback_outlet_created_idx on public.feedback (outlet_id, created_at);
create index feedback_created_at_idx on public.feedback (created_at);

revoke all on public.feedback from anon, authenticated;
grant select on public.feedback to authenticated;
alter table public.feedback enable row level security;
-- Written only by give_feedback below.
create policy "owners and managers read feedback at their outlets" on public.feedback
  for select to authenticated
  using (private.has_org_role(org_id, '{owner,manager}') and private.can_access_outlet(outlet_id));

-- What the rating page shows: whose bill it is, and whether it was rated already. Nothing about
-- the bill or the customer. Null until the bill has reached the server.
create function public.feedback_for(p_order uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'shop', org.name,
    'outlet', o.name,
    'given', exists (select 1 from public.feedback f where f.order_id = b.id)
  )
  from public.orders b
  join public.outlets o on o.id = b.outlet_id
  join public.orgs org on org.id = b.org_id
  where b.id = p_order and b.status <> 'void' and o.feedback_enabled
    and b.created_at > now() - interval '14 days';
$$;

-- One rating per bill, within two weeks. Says whether it was taken.
create function public.give_feedback(p_order uuid, p_rating int, p_comment text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_rows int;
begin
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'Pick 1 to 5 stars.' using errcode = '22023';
  end if;
  select b.* into v_order
  from public.orders b join public.outlets o on o.id = b.outlet_id
  where b.id = p_order and b.status <> 'void' and o.feedback_enabled
    and b.created_at > now() - interval '14 days';
  if v_order.id is null then
    raise exception 'We can''t find this bill.' using errcode = 'P0002';
  end if;
  insert into public.feedback (order_id, org_id, outlet_id, rating, comment)
  values (v_order.id, v_order.org_id, v_order.outlet_id, p_rating,
          nullif(left(trim(coalesce(p_comment, '')), 500), ''))
  on conflict (order_id) do nothing;
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

revoke all on function public.feedback_for, public.give_feedback from public;
grant execute on function public.feedback_for, public.give_feedback to anon, authenticated;

-- The owner's view of a range of business days: how many of each rating, and the latest ones.
-- Runs as the caller, so it only counts what they may read.
create function public.feedback_report(p_org uuid, p_from date, p_to date, p_outlet uuid default null)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with picked as (
    select f.rating, f.comment, f.created_at, f.order_id, o.name as outlet,
           b.bill_number, b.total_paise, b.customer_phone, b.business_date
    from public.feedback f
    join public.orders b on b.id = f.order_id
    join public.outlets o on o.id = f.outlet_id
    where f.org_id = p_org and b.business_date between p_from and p_to
      and (p_outlet is null or f.outlet_id = p_outlet)
  )
  select jsonb_build_object(
    'counts', (select jsonb_agg((select count(*) from picked where rating = r) order by r) from generate_series(1, 5) r),
    'bills', (
      select count(*) from public.orders b
      where b.org_id = p_org and b.status <> 'void' and b.business_date between p_from and p_to
        and (p_outlet is null or b.outlet_id = p_outlet)
    ),
    'latest', coalesce((
      select jsonb_agg(jsonb_build_object(
        'orderId', l.order_id, 'rating', l.rating, 'comment', l.comment, 'at', l.created_at,
        'outlet', l.outlet, 'billNumber', l.bill_number, 'totalPaise', l.total_paise,
        'customerPhone', l.customer_phone
      ) order by l.created_at desc)
      from (select * from picked order by created_at desc limit 200) l
    ), '[]'::jsonb)
  );
$$;
revoke all on function public.feedback_report from public, anon;
grant execute on function public.feedback_report to authenticated;
