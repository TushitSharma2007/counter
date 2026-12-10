-- Discount presets (the owner's named discounts, e.g. "Staff 20%") and tables per outlet (the table
-- map at the counter). Both load with the menu and are kept on the device, so they work offline.

create table public.discount_presets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 40),
  kind text not null check (kind in ('percent', 'amount')),
  -- Basis points for a percentage, paise for an amount.
  value int not null check (value > 0),
  sort int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  check (kind <> 'percent' or value <= 10000),
  check (kind <> 'amount' or value <= 10000000)
);
create unique index discount_presets_org_name_idx on public.discount_presets (org_id, lower(name));
create index discount_presets_created_at_idx on public.discount_presets (created_at);

create table public.outlet_tables (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  outlet_id uuid not null,
  -- As it is written on bills and kitchen tickets.
  name text not null check (length(trim(name)) between 1 and 20),
  -- "Garden", "First floor"; empty when the outlet has one room.
  area text not null default '' check (length(area) <= 30),
  seats int check (seats between 1 and 99),
  sort int not null default 0,
  created_at timestamptz not null default now(),
  foreign key (outlet_id, org_id) references public.outlets (id, org_id) on delete cascade
);
create unique index outlet_tables_outlet_name_idx on public.outlet_tables (outlet_id, lower(name));
create index outlet_tables_org_id_idx on public.outlet_tables (org_id);
create index outlet_tables_created_at_idx on public.outlet_tables (created_at);

revoke all on public.discount_presets, public.outlet_tables from anon;
alter table public.discount_presets enable row level security;
alter table public.outlet_tables enable row level security;

create policy "members read discount presets" on public.discount_presets
  for select to authenticated using (private.is_org_member(org_id));
create policy "owners add discount presets" on public.discount_presets
  for insert to authenticated with check (private.has_org_role(org_id, '{owner}'));
create policy "owners edit discount presets" on public.discount_presets
  for update to authenticated
  using (private.has_org_role(org_id, '{owner}')) with check (private.has_org_role(org_id, '{owner}'));
create policy "owners remove discount presets" on public.discount_presets
  for delete to authenticated using (private.has_org_role(org_id, '{owner}'));

create policy "staff read tables at their outlets" on public.outlet_tables
  for select to authenticated using (private.can_access_outlet(outlet_id));
create policy "managers add tables" on public.outlet_tables
  for insert to authenticated
  with check (private.has_org_role(org_id, '{owner,manager}') and private.can_access_outlet(outlet_id));
create policy "managers edit tables" on public.outlet_tables
  for update to authenticated
  using (private.has_org_role(org_id, '{owner,manager}') and private.can_access_outlet(outlet_id))
  with check (private.has_org_role(org_id, '{owner,manager}') and private.can_access_outlet(outlet_id));
create policy "managers remove tables" on public.outlet_tables
  for delete to authenticated
  using (private.has_org_role(org_id, '{owner,manager}') and private.can_access_outlet(outlet_id));

create trigger discount_presets_back_office_lock before insert or update or delete on public.discount_presets
  for each row execute function private.guard_back_office();
create trigger outlet_tables_back_office_lock before insert or update or delete on public.outlet_tables
  for each row execute function private.guard_back_office();

create or replace function public.save_running_order(p jsonb, p_secret text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_device public.devices := private.authorised_device((p ->> 'deviceId')::uuid, p_secret);
  v_order jsonb := p -> 'order';
  v_id uuid := (v_order ->> 'id')::uuid;
  v_existing public.running_orders;
  v_status text;
  v_kot jsonb;
  v_old public.kots;
  v_change jsonb;
  v_approver uuid;
  v_kot_device public.devices;
  v_i int;
begin
  if (v_order ->> 'outletId')::uuid is distinct from v_device.outlet_id then
    raise exception 'This device works for another outlet.' using errcode = '22023';
  end if;

  select * into v_existing from public.running_orders where id = v_id for update;
  if v_existing.id is not null and v_existing.outlet_id <> v_device.outlet_id then
    raise exception 'That order is from another outlet.' using errcode = '22023';
  end if;

  v_status := v_order ->> 'status';
  if v_status not in ('open', 'billed', 'cancelled') then
    raise exception 'Unknown order status %.', v_status using errcode = '22023';
  end if;
  -- Only a bill on the server makes an order billed.
  if exists (select 1 from public.orders where id = v_id) then
    v_status := 'billed';
  elsif v_status = 'billed' then
    v_status := 'open';
  end if;

  if v_existing.id is null then
    if not exists (
      select 1 from public.devices
      where id = (v_order ->> 'deviceId')::uuid and outlet_id = v_device.outlet_id
    ) then
      raise exception 'That order was opened on a device from another outlet.' using errcode = '22023';
    end if;
    insert into public.running_orders (
      id, org_id, outlet_id, device_id, order_type, table_label, customer_phone, status,
      cancel_reason, opened_by, opened_by_name, opened_at, rev, closed_at, customer_name,
      scheduled_for, note, draft
    ) values (
      v_id, v_device.org_id, v_device.outlet_id, (v_order ->> 'deviceId')::uuid,
      v_order ->> 'orderType', nullif(trim(v_order ->> 'table'), ''), v_order ->> 'customerPhone',
      v_status, case when v_status = 'cancelled' then coalesce(v_order ->> 'cancelReason', 'Cancelled') end,
      private.member_of(v_device.org_id, v_order -> 'openedBy' ->> 'membershipId'),
      v_order -> 'openedBy' ->> 'name', (v_order ->> 'openedAt')::timestamptz,
      greatest(coalesce((v_order ->> 'rev')::int, 1), 1),
      case when v_status <> 'open' then now() end,
      nullif(trim(v_order ->> 'customerName'), ''), (v_order ->> 'scheduledFor')::timestamptz,
      nullif(trim(v_order ->> 'note'), ''), p -> 'cart'
    );
  elsif v_existing.status = 'open' and (v_order ->> 'rev')::int > v_existing.rev then
    update public.running_orders set
      order_type = v_order ->> 'orderType',
      table_label = nullif(trim(v_order ->> 'table'), ''),
      customer_phone = v_order ->> 'customerPhone',
      customer_name = nullif(trim(v_order ->> 'customerName'), ''),
      scheduled_for = (v_order ->> 'scheduledFor')::timestamptz,
      note = nullif(trim(v_order ->> 'note'), ''),
      draft = p -> 'cart',
      status = v_status,
      cancel_reason = case when v_status = 'cancelled' then coalesce(v_order ->> 'cancelReason', 'Cancelled') end,
      rev = (v_order ->> 'rev')::int,
      closed_at = case when v_status <> 'open' then now() end,
      updated_at = now()
    where id = v_id;
    if v_status = 'cancelled' then
      insert into public.audit_log (org_id, outlet_id, actor_membership_id, action, entity, entity_id, details)
      values (v_device.org_id, v_device.outlet_id, null, 'order.cancel_running', 'running_order', v_id,
              jsonb_build_object('reason', v_order ->> 'cancelReason', 'deviceId', v_device.id));
    end if;
  end if;

  for v_kot in select * from jsonb_array_elements(coalesce(p -> 'kots', '[]')) loop
    if (v_kot ->> 'orderId')::uuid <> v_id then
      raise exception 'A KOT belongs to another order.' using errcode = '22023';
    end if;
    select * into v_old from public.kots where id = (v_kot ->> 'id')::uuid for update;

    if v_old.id is null then
      select * into v_kot_device from public.devices
      where id = (v_kot ->> 'deviceId')::uuid and outlet_id = v_device.outlet_id;
      if v_kot_device.id is null then
        raise exception 'That KOT was made on a device from another outlet.' using errcode = '22023';
      end if;
      insert into public.kots (
        id, org_id, outlet_id, order_id, device_id, device_code, business_date, kot_seq, items,
        version, cancelled, changes, created_by, created_by_name, created_at
      ) values (
        (v_kot ->> 'id')::uuid, v_device.org_id, v_device.outlet_id, v_id, v_kot_device.id,
        v_kot_device.code, (v_kot ->> 'businessDate')::date, (v_kot ->> 'seq')::int, v_kot -> 'items',
        (v_kot ->> 'version')::int, coalesce((v_kot ->> 'cancelled')::boolean, false),
        coalesce(v_kot -> 'changes', '[]'),
        private.member_of(v_device.org_id, v_kot -> 'createdBy' ->> 'membershipId'),
        v_kot -> 'createdBy' ->> 'name', (v_kot ->> 'createdAt')::timestamptz
      );
      v_old.changes := '[]';
      v_old.kitchen_status := 'new';
    elsif v_old.outlet_id <> v_device.outlet_id then
      raise exception 'That KOT is from another outlet.' using errcode = '22023';
    elsif (v_kot ->> 'version')::int > v_old.version then
      -- Two tables joined: the ticket follows the order it is now billed with.
      update public.kots set
        order_id = v_id,
        items = v_kot -> 'items',
        version = (v_kot ->> 'version')::int,
        cancelled = coalesce((v_kot ->> 'cancelled')::boolean, false),
        changes = coalesce(v_kot -> 'changes', '[]'),
        updated_at = now()
      where id = v_old.id;
    else
      continue;
    end if;

    -- New changes go in the audit log. Taking off what the kitchen already made needs a manager:
    -- kept and flagged when there isn't one, never refused (the customer has already been told).
    v_i := 0;
    for v_change in select * from jsonb_array_elements(coalesce(v_kot -> 'changes', '[]')) loop
      v_i := v_i + 1;
      if v_i <= jsonb_array_length(v_old.changes) then
        continue;
      end if;
      v_approver := null;
      if v_change -> 'approvedBy' ->> 'membershipId' is not null then
        select id into v_approver from public.memberships
        where id = (v_change -> 'approvedBy' ->> 'membershipId')::uuid and org_id = v_device.org_id
          and (role = 'owner' or (role = 'manager' and v_device.outlet_id = any (outlet_ids)));
      end if;
      insert into public.audit_log (org_id, outlet_id, actor_membership_id, action, entity, entity_id, details)
      values (
        v_device.org_id, v_device.outlet_id,
        private.member_of(v_device.org_id, v_change -> 'by' ->> 'membershipId'),
        case when coalesce((v_kot ->> 'cancelled')::boolean, false)
               and v_i = jsonb_array_length(v_kot -> 'changes') then 'kot.cancel' else 'kot.edit' end,
        'kot', (v_kot ->> 'id')::uuid,
        jsonb_build_object(
          'kot', v_kot ->> 'seq', 'deviceId', v_kot ->> 'deviceId', 'reason', v_change ->> 'reason',
          'removed', v_change -> 'removed', 'by', v_change -> 'by' ->> 'name',
          'approvedBy', v_approver,
          'kitchenStatus', v_old.kitchen_status,
          'unapproved', v_old.kitchen_status in ('ready', 'served') and v_approver is null
        )
      );
    end loop;
  end loop;

  update public.devices set last_seen_at = now() where id = v_device.id;
  return jsonb_build_object('id', v_id, 'status', (select status from public.running_orders where id = v_id));
end;
$$;
