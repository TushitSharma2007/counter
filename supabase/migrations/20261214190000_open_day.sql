-- The day stays open until staff close it (Close the day on the counter), never by the clock.
-- Bills and KOTs already carry the drawer's day from the device; cup counts and wasted cups are
-- dated here, so they follow the outlet's open drawer too.

-- The business day an outlet is working on: its newest open drawer's day, else the clock's.
-- A drawer left open more than two days does not hold the day back.
create function private.outlet_day(p_outlet uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select max(s.business_date) from public.shifts s
     where s.outlet_id = p_outlet and s.closed_at is null
       and s.business_date >= private.business_day_now(o.org_id) - 2),
    private.business_day_now(o.org_id))
  from public.outlets o where o.id = p_outlet;
$$;

revoke all on function private.outlet_day from public, anon, authenticated;

create or replace function pg_temp.patch(fn regprocedure, old text, new text) returns void
language plpgsql as $$
declare
  def text := pg_get_functiondef(fn);
  n int := (length(def) - length(replace(def, old, ''))) / length(old);
begin
  if n <> 1 then
    raise exception 'patch of %: found % times: %', fn, n, old;
  end if;
  execute replace(def, old, new);
end;
$$;

select pg_temp.patch('public.outlet_cups(uuid,uuid,text)',
  $$v_day := private.business_day_now(v_org);$$,
  $$v_day := private.outlet_day(p_outlet);$$);

select pg_temp.patch('public.count_cups(jsonb,uuid,text)',
  $$v_day := private.business_day_now(v_outlet.org_id);$$,
  $$v_day := private.outlet_day(v_outlet.id);$$);

select pg_temp.patch('public.waste_cups(jsonb,uuid,text)',
  $$private.business_day_now(v_outlet.org_id)$$,
  $$private.outlet_day(v_outlet.id)$$);

select pg_temp.patch('public.save_running_order(jsonb,text)',
  $$               private.business_day_now(v_device.org_id)
        from jsonb_array_elements(coalesce(v_change -> 'removed', '[]')) r$$,
  $$               private.outlet_day(v_device.outlet_id)
        from jsonb_array_elements(coalesce(v_change -> 'removed', '[]')) r$$);
