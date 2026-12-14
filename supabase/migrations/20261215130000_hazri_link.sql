-- Hazri link (CLAUDE.md §13, 15 Dec 2026): a café's attendance comes from Hazri (the staff
-- attendance app, its own project) into each outlet's sheet: IN, OUT and minutes worked. The
-- café's Hazri key (made in Hazri Settings) is set by the seller in Counter HQ with the Hazri shop
-- for each outlet. The key is server-only; the hourly sheets sync reads Hazri with it.
create table private.hazri_links (
  org_id uuid primary key references public.orgs (id) on delete cascade,
  api_key text not null check (api_key ~ '^hzk_[0-9a-f]{48}$'),
  hazri_name text not null check (length(hazri_name) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
revoke all on private.hazri_links from public, anon, authenticated;

-- Which Hazri shop each outlet is. Owners can see it; only the server writes it.
create table public.outlet_hazri (
  outlet_id uuid primary key,
  org_id uuid not null,
  shop_id uuid not null,
  shop_name text not null check (length(shop_name) between 1 and 200),
  created_at timestamptz not null default now(),
  foreign key (outlet_id, org_id) references public.outlets (id, org_id) on delete cascade
);
create index outlet_hazri_org_id_idx on public.outlet_hazri (org_id);
create index outlet_hazri_created_at_idx on public.outlet_hazri (created_at);
alter table public.outlet_hazri enable row level security;
create policy "owners see the hazri link" on public.outlet_hazri for select to authenticated
  using (private.has_org_role(org_id, array['owner']::public.app_role[]));
revoke all on public.outlet_hazri from anon;
revoke insert, update, delete on public.outlet_hazri from authenticated;

-- HQ: save the key (null keeps the one saved) and the outlets' shops (replaces them all).
create function public.hazri_link_save(p_org uuid, p_key text, p_name text, p_outlets jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'Only Counter HQ links Hazri.' using errcode = '42501';
  end if;
  if p_key is not null then
    insert into private.hazri_links (org_id, api_key, hazri_name)
    values (p_org, p_key, p_name)
    on conflict (org_id) do update
      set api_key = excluded.api_key, hazri_name = excluded.hazri_name, updated_at = now();
  elsif not exists (select 1 from private.hazri_links where org_id = p_org) then
    raise exception 'Paste the café''s Hazri key first.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(coalesce(p_outlets, '[]')) x
    where not exists (select 1 from public.outlets o
                      where o.id = (x ->> 'outletId')::uuid and o.org_id = p_org and not o.is_store)
  ) then
    raise exception 'An outlet is not in this café.' using errcode = '22023';
  end if;
  delete from public.outlet_hazri where org_id = p_org;
  insert into public.outlet_hazri (outlet_id, org_id, shop_id, shop_name)
  select (x ->> 'outletId')::uuid, p_org, (x ->> 'shopId')::uuid, x ->> 'shopName'
  from jsonb_array_elements(coalesce(p_outlets, '[]')) x;
end;
$$;
revoke execute on function public.hazri_link_save(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.hazri_link_save(uuid, text, text, jsonb) to service_role;

create function public.hazri_link_remove(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'Only Counter HQ links Hazri.' using errcode = '42501';
  end if;
  delete from public.outlet_hazri where org_id = p_org;
  delete from private.hazri_links where org_id = p_org;
end;
$$;
revoke execute on function public.hazri_link_remove(uuid) from public, anon, authenticated;
grant execute on function public.hazri_link_remove(uuid) to service_role;

-- The server (sheets sync, HQ): the key and the outlets' shops; null when not linked.
create function public.hazri_link_get(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'Server only.' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'key', l.api_key, 'name', l.hazri_name,
      'outlets', coalesce((
        select jsonb_agg(jsonb_build_object('outletId', h.outlet_id, 'shopId', h.shop_id,
                                            'shopName', h.shop_name))
        from public.outlet_hazri h where h.org_id = p_org), '[]'))
    from private.hazri_links l where l.org_id = p_org);
end;
$$;
revoke execute on function public.hazri_link_get(uuid) from public, anon, authenticated;
grant execute on function public.hazri_link_get(uuid) to service_role;
