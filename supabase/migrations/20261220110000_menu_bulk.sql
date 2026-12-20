-- Change many menu items at once (the menu screen's Actions): switch them on or off the menu,
-- move them to a category, set their GST rate or food mark, or raise or lower their prices by a
-- percentage or a fixed amount (sizes too; rounded to whole rupees). Owners only, like save_item.
-- Price changes are written to the audit log.
create function public.bulk_update_items(p_org uuid, p_ids uuid[], p jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n int;
  v_pct numeric := (p ->> 'pricePct')::numeric;
  v_step bigint := (p ->> 'priceStepPaise')::bigint;
begin
  if not private.has_org_role(p_org, '{owner}') then
    raise exception 'Only the owner can change the menu.' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_ids), 0) not between 1 and 500 then
    raise exception 'Pick between 1 and 500 items.' using errcode = '22023';
  end if;
  if v_pct is not null and (v_pct <= -100 or v_pct > 500) then
    raise exception 'A price change must be more than -100%% and at most 500%%.' using errcode = '22023';
  end if;
  if (p ->> 'categoryId') is not null and not exists (
    select 1 from public.categories where id = (p ->> 'categoryId')::uuid and org_id = p_org
  ) then
    raise exception 'Category not found.' using errcode = 'P0002';
  end if;

  update public.items set
    is_active = coalesce((p ->> 'isActive')::boolean, is_active),
    category_id = coalesce((p ->> 'categoryId')::uuid, category_id),
    tax_rate_bp = coalesce((p ->> 'taxRateBp')::int, tax_rate_bp),
    food = coalesce((p ->> 'food')::public.food_type, food),
    price_paise = private.bulk_price(price_paise, v_pct, v_step)
  where org_id = p_org and id = any(p_ids);
  get diagnostics v_n = row_count;

  if v_pct is not null or v_step is not null then
    update public.item_variants set price_paise = private.bulk_price(price_paise, v_pct, v_step)
    where org_id = p_org and item_id = any(p_ids);
    insert into public.audit_log (org_id, actor_membership_id, action, entity, details)
    values (
      p_org,
      (select id from public.memberships where org_id = p_org and user_id = auth.uid() limit 1),
      'menu.bulk_price', 'item',
      jsonb_build_object('items', v_n, 'pricePct', v_pct, 'priceStepPaise', v_step)
    );
  end if;
  return v_n;
end;
$$;

-- A price after a bulk change: by a percentage, or by a fixed amount, to whole rupees, never below 0.
create function private.bulk_price(p_price bigint, p_pct numeric, p_step bigint)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select case
    when p_pct is not null then greatest(0, round(p_price * (100 + p_pct) / 10000) * 100)::bigint
    when p_step is not null then greatest(0, p_price + p_step)
    else p_price
  end;
$$;

revoke execute on function public.bulk_update_items from public, anon;
grant execute on function public.bulk_update_items to authenticated;
