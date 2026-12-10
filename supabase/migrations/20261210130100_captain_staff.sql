-- Captains sign in with a PIN like cashiers; owners add them, managers may reset their PINs.
create or replace function private.pin_roles()
returns public.app_role[]
language sql
immutable
as $$ select '{manager,cashier,captain,kitchen}'::public.app_role[] $$;

create or replace function private.can_manage_member(p_member public.memberships)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_org_role(p_member.org_id, '{owner}')
    or (
      p_member.role in ('cashier', 'captain', 'kitchen')
      and exists (
        select 1 from public.memberships mine
        where mine.org_id = p_member.org_id
          and mine.user_id = (select auth.uid())
          and mine.is_active
          and mine.role = 'manager'
          and mine.outlet_ids && p_member.outlet_ids
      )
    );
$$;

create or replace function public.add_staff(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (p ->> 'orgId')::uuid;
  v_user uuid := (p ->> 'userId')::uuid;
  v_role public.app_role := (p ->> 'role')::public.app_role;
  v_outlets uuid[] := array(select jsonb_array_elements_text(coalesce(p -> 'outletIds', '[]'))::uuid);
  v_membership uuid;
begin
  if not private.has_org_role(v_org, '{owner}') then
    raise exception 'Only the owner can add staff.' using errcode = '42501';
  end if;
  if v_role not in ('manager', 'cashier', 'captain', 'kitchen') then
    raise exception 'Staff are managers, cashiers, captains or kitchen.' using errcode = '22023';
  end if;
  if cardinality(v_outlets) = 0 or not private.outlets_in_org(v_org, v_outlets) then
    raise exception 'Pick at least one of your outlets.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from auth.users u
    where u.id = v_user
      and u.raw_app_meta_data ->> 'created_by' = (select auth.uid())::text
      and u.created_at > now() - interval '10 minutes'
  ) or exists (select 1 from public.profiles where id = v_user) then
    raise exception 'That login can''t be added as staff.' using errcode = '42501';
  end if;

  insert into public.profiles (id, full_name, phone)
  values (v_user, trim(p ->> 'name'), nullif(regexp_replace(coalesce(p ->> 'phone', ''), '\D', '', 'g'), ''));

  insert into public.memberships (org_id, user_id, role, outlet_ids)
  values (v_org, v_user, v_role, v_outlets)
  returning id into v_membership;

  if nullif(p ->> 'pin', '') is not null then
    if not private.is_acceptable_pin(p ->> 'pin') then
      raise exception 'Use 4 digits that aren''t all the same or in a row.' using errcode = '22023';
    end if;
    insert into public.staff_pins (membership_id, pin_hash)
    values (v_membership, extensions.crypt(p ->> 'pin', extensions.gen_salt('bf', 8)));
  end if;

  return v_membership;
end;
$$;

create or replace function public.update_staff(p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member public.memberships;
  v_outlets uuid[];
begin
  select * into v_member from public.memberships where id = (p ->> 'membershipId')::uuid;
  if v_member.id is null or not private.has_org_role(v_member.org_id, '{owner}') then
    raise exception 'Only the owner can change staff.' using errcode = '42501';
  end if;

  if p ? 'name' or p ? 'phone' then
    update public.profiles set
      full_name = coalesce(nullif(trim(p ->> 'name'), ''), full_name),
      phone = case when p ? 'phone'
                   then nullif(regexp_replace(coalesce(p ->> 'phone', ''), '\D', '', 'g'), '')
                   else phone end
    where id = v_member.user_id;
  end if;

  if v_member.role = 'owner' then
    if p ? 'role' or p ? 'outletIds' or p ? 'isActive' then
      raise exception 'The owner''s role can''t be changed here.' using errcode = '22023';
    end if;
    return;
  end if;

  if p ? 'role' and (p ->> 'role') not in ('manager', 'cashier', 'captain', 'kitchen') then
    raise exception 'Staff are managers, cashiers, captains or kitchen.' using errcode = '22023';
  end if;
  if p ? 'outletIds' then
    v_outlets := array(select jsonb_array_elements_text(p -> 'outletIds')::uuid);
    if cardinality(v_outlets) = 0 or not private.outlets_in_org(v_member.org_id, v_outlets) then
      raise exception 'Pick at least one of your outlets.' using errcode = '22023';
    end if;
  end if;

  update public.memberships set
    role = coalesce((p ->> 'role')::public.app_role, role),
    outlet_ids = coalesce(v_outlets, outlet_ids),
    is_active = coalesce((p ->> 'isActive')::boolean, is_active)
  where id = v_member.id;
end;
$$;
