-- Inventory v2, step B: things the café makes itself (cold brew concentrate, syrups, sweet foam).
--
-- A prepared material is an ordinary material with a batch yield ("one batch makes 2 L"). Its
-- batch recipe is a set of recipe_lines with prepared_id set. Making a batch takes the inputs out
-- of stock and puts the batch in, at what the inputs cost, so sales of drinks that use it are
-- costed through it like any other material.
--
-- Inputs must be bought materials: no batch inside a batch, so there are no loops.

alter table public.raw_materials
  add column batch_yield numeric(14, 3) check (batch_yield > 0);
comment on column public.raw_materials.batch_yield is
  'Made here: how much one batch of its batch recipe makes (in its unit). Null: bought.';

alter table public.recipe_lines add column prepared_id uuid;
alter table public.recipe_lines
  add constraint recipe_lines_prepared_fk foreign key (prepared_id, org_id)
    references public.raw_materials (id, org_id) on delete cascade;
alter table public.recipe_lines drop constraint recipe_lines_check;
alter table public.recipe_lines
  add constraint recipe_lines_one_owner check (num_nonnulls(item_id, modifier_id, prepared_id) = 1);
alter table public.recipe_lines
  add constraint recipe_lines_not_itself check (prepared_id is null or prepared_id <> raw_material_id);
drop index public.recipe_lines_one_per_material;
create unique index recipe_lines_one_per_material
  on public.recipe_lines (coalesce(item_id, modifier_id, prepared_id),
                          coalesce(variant_id, '00000000-0000-0000-0000-000000000000'), raw_material_id);
create index recipe_lines_prepared_idx on public.recipe_lines (prepared_id) where prepared_id is not null;

alter table public.stock_movements drop constraint stock_movements_kind_check;
alter table public.stock_movements add constraint stock_movements_kind_check check (kind in (
  'opening', 'purchase', 'sale', 'void', 'wastage', 'count', 'transfer_in', 'transfer_out',
  'production_in', 'production_out'));
-- One batch: the inputs it used and what it made.
alter table public.stock_movements add column production_id uuid;
create index stock_movements_production_idx on public.stock_movements (production_id)
  where production_id is not null;

-- Batch lines belong to a material that is made here, and use only bought materials.
create function private.check_batch_line()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.prepared_id is null then
    return new;
  end if;
  if not exists (select 1 from public.raw_materials where id = new.prepared_id and batch_yield is not null) then
    raise exception 'Only materials made here have a batch recipe.' using errcode = '22023';
  end if;
  if exists (select 1 from public.raw_materials where id = new.raw_material_id and batch_yield is not null) then
    raise exception 'A batch can only use bought materials.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger recipe_lines_check_batch before insert or update on public.recipe_lines
  for each row execute function private.check_batch_line();

-- Switching a material between bought and made here keeps the rules above true.
create function private.check_made_here()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.batch_yield is not null and old.batch_yield is null
     and exists (select 1 from public.recipe_lines where raw_material_id = new.id and prepared_id is not null) then
    raise exception '% is used in a batch recipe, so it can''t be made here too.', new.name
      using errcode = '22023';
  end if;
  if new.batch_yield is null and old.batch_yield is not null then
    delete from public.recipe_lines where prepared_id = new.id;
  end if;
  return new;
end;
$$;
create trigger raw_materials_check_made_here before update of batch_yield on public.raw_materials
  for each row execute function private.check_made_here();

revoke all on function private.check_batch_line, private.check_made_here from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- p: { materialId, lines: [{ materialId, qty }] }. Owners only. Replaces the batch recipe and
-- sets the material's cost from it (what one batch costs today ÷ what it makes).
-- ---------------------------------------------------------------------------------------------
create function public.save_batch_recipe(p jsonb)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_made public.raw_materials;
  v_line jsonb;
  v_cost numeric;
begin
  select * into v_made from public.raw_materials where id = (p ->> 'materialId')::uuid;
  if v_made.id is null or not private.has_org_role(v_made.org_id, '{owner}') then
    raise exception 'Only the owner changes recipes.' using errcode = '42501';
  end if;
  if v_made.batch_yield is null then
    raise exception 'Mark % as made here first.', v_made.name using errcode = '22023';
  end if;
  for v_line in select * from jsonb_array_elements(coalesce(p -> 'lines', '[]')) loop
    if coalesce((v_line ->> 'qty')::numeric, 0) <= 0 then
      raise exception 'Quantities must be positive.' using errcode = '22023';
    end if;
  end loop;

  delete from public.recipe_lines where prepared_id = v_made.id;
  insert into public.recipe_lines (org_id, prepared_id, raw_material_id, qty)
  select v_made.org_id, v_made.id, m.id, (l ->> 'qty')::numeric
  from jsonb_array_elements(coalesce(p -> 'lines', '[]')) l
  join public.raw_materials m on m.id = (l ->> 'materialId')::uuid and m.org_id = v_made.org_id;

  select coalesce(sum(rl.qty * m.cost_paise_per_unit), 0) / v_made.batch_yield into v_cost
  from public.recipe_lines rl join public.raw_materials m on m.id = rl.raw_material_id
  where rl.prepared_id = v_made.id;
  if exists (select 1 from public.recipe_lines where prepared_id = v_made.id) then
    update public.raw_materials set cost_paise_per_unit = round(v_cost, 4) where id = v_made.id;
  end if;
  return round(v_cost, 4);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- p: { outletId, materialId, qty, note? }. An owner, or a manager at that outlet. qty is how
-- much was made (in the material's unit); the inputs are its batch recipe scaled to that.
-- ---------------------------------------------------------------------------------------------
create function public.record_production(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_outlet public.outlets := private.runs_outlet((p ->> 'outletId')::uuid);
  v_made public.raw_materials;
  v_qty numeric := (p ->> 'qty')::numeric;
  v_scale numeric;
  v_cost numeric;
  v_unit numeric;
  v_id uuid := gen_random_uuid();
begin
  select * into v_made from public.raw_materials
  where id = (p ->> 'materialId')::uuid and org_id = v_outlet.org_id and is_active;
  if v_made.id is null or v_made.batch_yield is null then
    raise exception 'That isn''t something made here.' using errcode = '22023';
  end if;
  if v_qty is null or v_qty <= 0 or v_qty > 10000000 then
    raise exception 'Enter how much was made.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.recipe_lines where prepared_id = v_made.id) then
    raise exception 'Add the batch recipe for % first.', v_made.name using errcode = '22023';
  end if;
  v_scale := v_qty / v_made.batch_yield;

  insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise,
                                      production_id, reason)
  select v_outlet.org_id, v_outlet.id, m.id, 'production_out', -round(rl.qty * v_scale, 3),
         m.cost_paise_per_unit, v_id, 'Made ' || v_made.name
  from public.recipe_lines rl join public.raw_materials m on m.id = rl.raw_material_id
  where rl.prepared_id = v_made.id and round(rl.qty * v_scale, 3) <> 0;

  select coalesce(sum(-qty * unit_cost_paise), 0) into v_cost
  from public.stock_movements where production_id = v_id;
  v_unit := round(v_cost / v_qty, 4);

  insert into public.stock_movements (org_id, outlet_id, raw_material_id, kind, qty, unit_cost_paise,
                                      production_id, reason)
  values (v_outlet.org_id, v_outlet.id, v_made.id, 'production_in', v_qty, v_unit, v_id,
          nullif(trim(coalesce(p ->> 'note', '')), ''));
  -- What it cost to make is what it costs from now on.
  update public.raw_materials set cost_paise_per_unit = v_unit where id = v_made.id;
  return v_id;
end;
$$;

revoke all on function public.save_batch_recipe, public.record_production from public, anon;
grant execute on function public.save_batch_recipe, public.record_production to authenticated;
