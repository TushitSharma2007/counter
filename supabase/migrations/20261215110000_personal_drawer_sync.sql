-- A personal device keeps a cash drawer too (CLAUDE.md §13, 14 Dec 2026), so the server takes its
-- drawer: record_shift still refused any device but a counter tablet, and the owner's PC (T3)
-- showed "Only counter tablets keep a cash drawer" under Bills. authorised_device already checks
-- that a personal device belongs to the signed-in user.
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

-- The check's line endings vary, so the condition alone is switched off.
select pg_temp.patch('public.record_shift(jsonb,text)',
  $$if v_device.kind <> 'counter' then$$,
  $$if false then$$);
