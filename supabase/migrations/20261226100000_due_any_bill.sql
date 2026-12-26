-- Put any paid bill on due (CLAUDE.md §13, 26 Dec 2026), like Aurevyn's Credit: a bill billed with
-- no customer number can still go on due, with the customer's name and number given with the
-- change. They are saved on the bill (and the name in customers) in the same change, so the due
-- shows under Dues like any other. A bill that already has a number keeps it.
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

select pg_temp.patch('public.change_payments(jsonb,text)',
  $$if exists (select 1 from public.payments where order_id = v_order.id and mode::text = 'advance') then$$,
  $$-- On due with no number on the bill: the customer comes with the change.
  if v_order.customer_phone is null and p -> 'customer' is not null
     and jsonb_typeof(p -> 'customer') = 'object' then
    if coalesce(p -> 'customer' ->> 'phone', '') !~ '^[6-9][0-9]{9}$'
       or length(trim(coalesce(p -> 'customer' ->> 'name', ''))) = 0 then
      raise exception 'A due needs the customer''s name and 10-digit number.' using errcode = '22023';
    end if;
    update public.orders
      set customer_phone = p -> 'customer' ->> 'phone',
          customer_name = left(trim(p -> 'customer' ->> 'name'), 80)
      where id = v_order.id
      returning * into v_order;
    begin
      insert into public.customers (org_id, phone, name)
      values (v_order.org_id, v_order.customer_phone, v_order.customer_name)
      on conflict (org_id, phone) do update set name = excluded.name
        where public.customers.name is distinct from excluded.name;
    exception when insufficient_privilege then
      null;
    end;
  end if;

  if exists (select 1 from public.payments where order_id = v_order.id and mode::text = 'advance') then$$);

-- The audit log says who the due was put on.
select pg_temp.patch('public.change_payments(jsonb,text)',
  $$'deviceId', v_device.id, 'at', p ->> 'at')$$,
  $$'deviceId', v_device.id, 'at', p ->> 'at', 'customer', p -> 'customer')$$);
