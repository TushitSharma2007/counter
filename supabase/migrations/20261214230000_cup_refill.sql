-- The Cups tab's refill (sealed cups, SRC, opened when the counter's open cups, TOC, fall to 24)
-- carries what is still sealed from day to day, so the export also gives the cup days before the
-- sheet's range, from the outlet's first cup movement.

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
  $$    'cups', private.cup_rows(p_outlet, v_from, v_to),$$,
  $$    'cups', private.cup_rows(p_outlet, v_from, v_to),
    'cupsEarlier', private.cup_rows(p_outlet,
      coalesce((select min(s.business_date) from public.stock_movements s
                join public.raw_materials m on m.id = s.raw_material_id and m.is_cup
                where s.outlet_id = p_outlet), v_from),
      v_from - 1),$$);
