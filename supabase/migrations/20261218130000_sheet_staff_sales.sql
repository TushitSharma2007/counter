-- Staff performance in the outlet's sheet (18 Dec 2026): bills and sales per staff member per
-- day, so the Staff tab can put them next to the hours worked from Hazri.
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

select pg_temp.patch('public.outlet_sheet_export(uuid)',
  $$'timings', private.outlet_timings(p_outlet, v_from, v_to),$$,
  $$'timings', private.outlet_timings(p_outlet, v_from, v_to),
    'staff', coalesce((
      select jsonb_agg(jsonb_build_object('day', s.day, 'name', s.name, 'bills', s.bills,
                                          'salesPaise', s.sales) order by s.day, s.name)
      from (
        select o.business_date as day, coalesce(o.billed_by_name, 'Unknown') as name,
               count(*) as bills, sum(o.total_paise) as sales
        from public.orders o
        where o.outlet_id = p_outlet and o.status = 'paid'
          and o.business_date between v_from and v_to
        group by 1, 2
      ) s), '[]'),$$);
