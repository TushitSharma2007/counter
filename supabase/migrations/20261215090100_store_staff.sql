-- The central store's own people and tablet.
--
-- Store staff (role store) sign in with a PIN on a tablet paired to the store, and work only
-- there: stock, purchases (with their rates, which set the material's cost), batches made,
-- dispatches to outlets, counts and wastage. They never see sales. The store may now have a
-- paired tablet (never a personal device), and nothing is ever billed there.

create or replace function private.pin_roles()
returns public.app_role[]
language sql
immutable
as $$ select '{manager,cashier,captain,kitchen,store}'::public.app_role[] $$;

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

-- Managers at the store may reset store staff PINs, like cashiers at their outlets.
select pg_temp.patch('private.can_manage_member(public.memberships)',
  $$p_member.role in ('cashier', 'captain', 'kitchen')$$,
  $$p_member.role in ('cashier', 'captain', 'kitchen', 'store')$$);

-- Only the store: store staff have nothing to do at an outlet.
create function private.store_only(p_role public.app_role, p_outlets uuid[])
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_role = 'store' and exists (
    select 1 from unnest(p_outlets) x left join public.outlets o on o.id = x where not coalesce(o.is_store, false)
  ) then
    raise exception 'Store staff work only at the central store.' using errcode = '22023';
  end if;
  if p_role in ('cashier', 'captain', 'kitchen') and exists (
    select 1 from unnest(p_outlets) x join public.outlets o on o.id = x where o.is_store
  ) then
    raise exception 'Nobody bills at the central store: pick Store staff.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function private.store_only from public, anon, authenticated;

select pg_temp.patch('public.add_staff(jsonb)',
  $$  if v_role not in ('manager', 'cashier', 'captain', 'kitchen') then
    raise exception 'Staff are managers, cashiers, captains or kitchen.' using errcode = '22023';
  end if;$$,
  $$  if v_role not in ('manager', 'cashier', 'captain', 'kitchen', 'store') then
    raise exception 'Staff are managers, cashiers, captains, kitchen or store.' using errcode = '22023';
  end if;$$);
select pg_temp.patch('public.add_staff(jsonb)',
  $$    raise exception 'Pick at least one of your outlets.' using errcode = '22023';
  end if;$$,
  $$    raise exception 'Pick at least one of your outlets.' using errcode = '22023';
  end if;
  perform private.store_only(v_role, v_outlets);$$);

select pg_temp.patch('public.update_staff(jsonb)',
  $$  if p ? 'role' and (p ->> 'role') not in ('manager', 'cashier', 'captain', 'kitchen') then
    raise exception 'Staff are managers, cashiers, captains or kitchen.' using errcode = '22023';
  end if;$$,
  $$  if p ? 'role' and (p ->> 'role') not in ('manager', 'cashier', 'captain', 'kitchen', 'store') then
    raise exception 'Staff are managers, cashiers, captains, kitchen or store.' using errcode = '22023';
  end if;$$);
select pg_temp.patch('public.update_staff(jsonb)',
  $$  update public.memberships set
    role = coalesce((p ->> 'role')::public.app_role, role),$$,
  $$  perform private.store_only(coalesce((p ->> 'role')::public.app_role, v_member.role),
                             coalesce(v_outlets, v_member.outlet_ids));
  update public.memberships set
    role = coalesce((p ->> 'role')::public.app_role, role),$$);

-- A tablet may be paired to the store (it never bills); an owner's own phone may not.
create or replace function private.no_billing_at_store()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'personal' and exists (select 1 from public.outlets o where o.id = new.outlet_id and o.is_store) then
    raise exception 'The central store doesn''t bill.' using errcode = '22023';
  end if;
  return new;
end;
$$;

create function private.no_bills_at_store()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.outlets o where o.id = new.outlet_id and o.is_store) then
    raise exception 'The central store doesn''t bill.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function private.no_bills_at_store from public, anon, authenticated;
create trigger orders_not_at_store before insert on public.orders
  for each row execute function private.no_bills_at_store();

-- Store staff run the store: purchases, batches, counts, wastage and dispatches go through this.
select pg_temp.patch('private.runs_outlet(uuid)',
  $$     or not private.has_org_role(v_outlet.org_id, '{owner,manager}')$$,
  $$     or not (private.has_org_role(v_outlet.org_id, '{owner,manager}')
             or (v_outlet.is_store and private.has_org_role(v_outlet.org_id, '{store}')))$$);

-- What store staff read: materials, batch recipes, vendors (and add one), and the store's own
-- stock, purchases and orders.
create policy "store staff read materials" on public.raw_materials
  for select to authenticated using (private.has_org_role(org_id, '{store}'));
create policy "store staff read batch recipes" on public.recipe_lines
  for select to authenticated using (prepared_id is not null and private.has_org_role(org_id, '{store}'));
create policy "store staff read vendors" on public.vendors
  for select to authenticated using (private.has_org_role(org_id, '{store}'));
create policy "store staff add vendors" on public.vendors
  for insert to authenticated with check (private.has_org_role(org_id, '{store}'));
create policy "store staff read the store's purchases" on public.purchases
  for select to authenticated using (private.has_org_role(org_id, '{store}') and private.can_access_outlet(outlet_id));
create policy "store staff read the store's stock" on public.stock_movements
  for select to authenticated using (private.has_org_role(org_id, '{store}') and private.can_access_outlet(outlet_id));
create policy "store staff read orders to and from the store" on public.stock_orders
  for select to authenticated
  using (private.has_org_role(org_id, '{store}')
         and (private.can_access_outlet(outlet_id) or private.can_access_outlet(from_outlet_id)));

-- A tablet knows when it is at the store: it opens the store screen, not billing.
select pg_temp.patch('public.device_roster(uuid,text)',
  $$'outlet', jsonb_build_object('id', o.id, 'name', o.name, 'code', o.code, 'orgName', g.name),$$,
  $$'outlet', jsonb_build_object('id', o.id, 'name', o.name, 'code', o.code, 'orgName', g.name,
                                 'isStore', o.is_store),$$);

-- Where the store sends: every outlet of the business that sells, for whoever runs the store
-- (store staff read no outlet but their own).
create function public.store_destinations(p_store uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_store public.outlets := private.runs_outlet(p_store);
begin
  if not v_store.is_store then
    raise exception 'That isn''t the central store.' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'code', o.code) order by o.name)
    from public.outlets o where o.org_id = v_store.org_id and o.is_active and not o.is_store), '[]');
end;
$$;
revoke all on function public.store_destinations from public, anon;
grant execute on function public.store_destinations to authenticated;
