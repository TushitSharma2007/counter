-- Stock moved without a date of its own (wastage, counts, transfers, batches made here) was dated
-- by the calendar in India, so anything done between midnight and the café's day-close hour
-- landed on the next business day and went missing from "Today". Sales and purchases already
-- pass their own business date; the rest now take the org's business day, like bills do.

alter table public.stock_movements alter column business_date drop default;

create function private.stock_movement_business_date() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.business_date is null then
    select ((new.created_at at time zone 'Asia/Kolkata') - make_interval(hours => o.day_close_hour))::date
    into new.business_date
    from public.orgs o where o.id = new.org_id;
  end if;
  return new;
end;
$$;
revoke all on function private.stock_movement_business_date() from public, anon, authenticated;

create trigger stock_movements_business_date before insert on public.stock_movements
for each row execute function private.stock_movement_business_date();

-- Put past ones on the right day. Sales, voids and purchases carry their own date: left alone.
update public.stock_movements s
set business_date = ((s.created_at at time zone 'Asia/Kolkata') - make_interval(hours => o.day_close_hour))::date
from public.orgs o
where o.id = s.org_id
  and s.kind not in ('sale', 'void', 'purchase')
  and s.business_date
      <> ((s.created_at at time zone 'Asia/Kolkata') - make_interval(hours => o.day_close_hour))::date;
