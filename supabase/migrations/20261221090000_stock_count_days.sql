-- Inventory overview: the business days in [from, to] on which stock was counted at an outlet
-- (any count, cups included), for the month's count tracker.

create function public.stock_count_days(p_outlet uuid, p_from date, p_to date)
returns date[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_outlet public.outlets := private.runs_outlet(p_outlet);
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Pick up to 62 days.' using errcode = '22023';
  end if;
  return coalesce((
    select array_agg(distinct s.business_date order by s.business_date)
    from public.stock_movements s
    where s.outlet_id = v_outlet.id
      and s.kind = 'count'
      and s.business_date between p_from and p_to
  ), '{}'::date[]);
end;
$$;

revoke all on function public.stock_count_days from public, anon;
grant execute on function public.stock_count_days to authenticated;
