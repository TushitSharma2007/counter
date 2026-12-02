-- The subscription lock, enforced by the database (not only the screens). Once a business's
-- last period has ended and the grace days are over, signed-in people can no longer change the
-- back office: menu, staff, new counter tablets, expenses, inventory set-up and stock changes,
-- customer names. Reading stays open, so the owner can still see and export their data.
--
-- Billing is never locked: bills, voids, shifts and cash, the owner's own phone, marking items
-- sold out, PIN resets, and sales taking stock all go on. Counter HQ (the secret key) and
-- device-key calls have no signed-in user and pass, so the seller can always fix data.

create function private.guard_back_office()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  if (select auth.uid()) is null or (select auth.role()) = 'service_role' then
    return coalesce(new, old);
  end if;
  v_org := coalesce(new.org_id, old.org_id);
  if private.subscription_state(v_org) ->> 'state' = 'locked' then
    raise exception 'Your subscription has ended, so menu, staff and reports are locked. Billing still works.'
      using errcode = '42501', hint = 'subscription_locked';
  end if;
  return coalesce(new, old);
end;
$$;

-- Stock: only changes made by people (purchases, wastage, counts, transfers), not sales.
create function private.guard_stock_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind in ('sale', 'void') then
    return new;
  end if;
  return private.guard_back_office_row(new.org_id, new);
end;
$$;

-- New counter tablets only; the owner's own phone (personal devices) keeps billing.
create function private.guard_counter_device()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind <> 'counter' then
    return new;
  end if;
  return private.guard_back_office_row(new.org_id, new);
end;
$$;

create function private.guard_back_office_row(p_org uuid, p_row anyelement)
returns anyelement
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and (select auth.role()) is distinct from 'service_role'
     and private.subscription_state(p_org) ->> 'state' = 'locked' then
    raise exception 'Your subscription has ended, so menu, staff and reports are locked. Billing still works.'
      using errcode = '42501', hint = 'subscription_locked';
  end if;
  return p_row;
end;
$$;

revoke all on function private.guard_back_office, private.guard_stock_change, private.guard_counter_device,
  private.guard_back_office_row from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array[
    'categories', 'items', 'item_variants', 'modifier_groups', 'modifiers', 'item_modifier_groups',
    'memberships', 'device_pairings', 'expenses', 'raw_materials', 'recipe_lines', 'vendors',
    'purchases', 'customers'
  ] loop
    execute format(
      'create trigger %I before insert or update or delete on public.%I
         for each row execute function private.guard_back_office()',
      t || '_back_office_lock', t);
  end loop;
end;
$$;

create trigger stock_movements_back_office_lock before insert on public.stock_movements
  for each row execute function private.guard_stock_change();
create trigger devices_back_office_lock before insert on public.devices
  for each row execute function private.guard_counter_device();
