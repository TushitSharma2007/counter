-- A personal device was one per person per outlet, so the same login open in two places (the
-- Windows app and a phone) shared one code. Both numbered bills and KOTs from the same series, and
-- the server refused the second one. Now every install (a browser, or an installed app) is its own
-- device with its own code, so two can never give out the same number.
--
-- Rows with no install_id are from before this: they stay, so what was made on them still syncs.

alter table public.devices
  add column install_id uuid,
  add constraint devices_install_personal check (install_id is null or kind = 'personal');

drop index public.devices_one_personal_per_outlet;
create unique index devices_one_personal_per_install
  on public.devices (outlet_id, user_id, install_id) nulls not distinct
  where kind = 'personal' and revoked_at is null;

drop function public.ensure_personal_device(uuid, text);

-- The caller's device at an outlet for this install, created the first time. Idempotent.
create function public.ensure_personal_device(p_outlet_id uuid, p_label text, p_install_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_next int;
  v_device public.devices;
begin
  select org_id into v_org from public.outlets where id = p_outlet_id and is_active;
  if v_org is null
     or not private.has_org_role(v_org, '{owner,manager}')
     or not private.can_access_outlet(p_outlet_id)
  then
    raise exception 'You can''t bill at this outlet.' using errcode = '42501';
  end if;

  -- Serialise code assignment per outlet (shared with register_device), and two tabs asking at once.
  perform 1 from public.outlets where id = p_outlet_id for update;

  select * into v_device from public.devices
  where outlet_id = p_outlet_id and user_id = (select auth.uid())
    and install_id is not distinct from p_install_id
    and kind = 'personal' and revoked_at is null;

  if v_device.id is null then
    select coalesce(max(substr(code, 2)::int), 0) + 1 into v_next
    from public.devices where outlet_id = p_outlet_id;

    insert into public.devices (org_id, outlet_id, code, label, kind, user_id, created_by, install_id)
    values (
      v_org, p_outlet_id, 'T' || v_next, trim(p_label), 'personal',
      (select auth.uid()), (select auth.uid()), p_install_id
    )
    returning * into v_device;
  end if;

  update public.devices set last_seen_at = now() where id = v_device.id;

  return jsonb_build_object(
    'deviceId', v_device.id,
    'outletId', v_device.outlet_id,
    'code', v_device.code,
    'label', v_device.label
  );
end;
$$;

revoke all on function public.ensure_personal_device(uuid, text, uuid) from public, anon;
grant execute on function public.ensure_personal_device(uuid, text, uuid) to authenticated;
