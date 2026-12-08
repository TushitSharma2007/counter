-- Inventory v2, step D: SOPs. Written steps for making a menu item or a batch made in-house,
-- set by the owner with its recipe and read by staff at the counter and in the kitchen.

create table public.sops (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs (id) on delete cascade,
  item_id uuid,
  -- A material made here (cold brew, syrup): how to make a batch.
  material_id uuid,
  steps text not null check (length(trim(steps)) between 1 and 4000),
  updated_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (num_nonnulls(item_id, material_id) = 1),
  foreign key (item_id, org_id) references public.items (id, org_id) on delete cascade,
  foreign key (material_id, org_id) references public.raw_materials (id, org_id) on delete cascade
);
create unique index sops_one_per_item on public.sops (item_id) where item_id is not null;
create unique index sops_one_per_material on public.sops (material_id) where material_id is not null;
create index sops_org_id_idx on public.sops (org_id);
create index sops_created_at_idx on public.sops (created_at);

alter table public.sops enable row level security;
create policy "members read sops" on public.sops
  for select to authenticated using (private.has_org_role(org_id, '{owner,manager,cashier,kitchen}'));
create policy "owners add sops" on public.sops
  for insert to authenticated with check (private.has_org_role(org_id, '{owner}'));
create policy "owners edit sops" on public.sops
  for update to authenticated using (private.has_org_role(org_id, '{owner}'))
  with check (private.has_org_role(org_id, '{owner}'));
create policy "owners remove sops" on public.sops
  for delete to authenticated using (private.has_org_role(org_id, '{owner}'));

create trigger sops_back_office_lock before insert or update or delete on public.sops
  for each row execute function private.guard_back_office();

create function private.touch_sop()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;
create trigger sops_touch before update on public.sops
  for each row execute function private.touch_sop();

-- The SOPs a counter or kitchen screen at this outlet shows, read with the device key (staff
-- signed in offline have no session) or the signed-in person's access.
create function public.outlet_sops(p_outlet uuid, p_device uuid default null, p_secret text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  perform private.check_outlet_access(p_outlet, p_device, p_secret);
  select org_id into v_org from public.outlets where id = p_outlet;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'itemId', s.item_id, 'materialId', s.material_id,
             'name', coalesce(i.name, m.name), 'steps', s.steps, 'updatedAt', s.updated_at
           ) order by s.material_id is not null, coalesce(i.name, m.name))
    from public.sops s
    left join public.items i on i.id = s.item_id
    left join public.raw_materials m on m.id = s.material_id
    where s.org_id = v_org and coalesce(i.is_active, m.is_active)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.outlet_sops from public;
grant execute on function public.outlet_sops to anon, authenticated;
