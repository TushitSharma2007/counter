-- KOTs (kitchen order tickets) and running orders. Reverses the 10 Nov decision to have no KOT.
--
-- A running order is a bill-to-be: opened on a counter, its tickets (KOTs) sent to the kitchen
-- before or with the bill. When the bill is paid it takes the running order's id, so the bill and
-- its tickets stay linked. Every counter and kitchen screen at the outlet sees them live.
--
-- Offline first: a counter makes and numbers its KOTs itself (KOT 1, 2, 3… per device per business
-- day), prints them and queues them; save_running_order sends the order and its tickets, as many
-- times as needed. Counter changes to a ticket carry a version: the highest one wins. The kitchen's
-- progress (new → preparing → ready → served) is kept apart, so neither overwrites the other.
-- Taking items off a ticket, or cancelling it, is kept with who, why and (for one the kitchen had
-- already made) the manager who approved it, and goes in the audit log. Never locked by the
-- subscription: this is the counter.

alter table public.outlets add column kots_enabled boolean not null default true;
comment on column public.outlets.kots_enabled is
  'Send kitchen tickets (KOTs) from billing, and show the live kitchen view.';

create type public.kitchen_status as enum ('new', 'preparing', 'ready', 'served');

create table public.running_orders (
  -- UUIDv7 made on the device; the bill gets the same id.
  id uuid primary key,
  org_id uuid not null,
  outlet_id uuid not null,
  device_id uuid not null,
  order_type text not null check (order_type in ('counter', 'takeaway', 'dine_in', 'delivery')),
  table_label text check (length(table_label) between 1 and 20),
  customer_phone text check (customer_phone ~ '^[6-9]\d{9}$'),
  status text not null default 'open' check (status in ('open', 'billed', 'cancelled')),
  cancel_reason text,
  opened_by uuid references public.memberships (id) on delete set null,
  opened_by_name text not null,
  opened_at timestamptz not null,
  rev int not null default 1 check (rev > 0),
  closed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (id, org_id),
  foreign key (outlet_id, org_id) references public.outlets (id, org_id),
  foreign key (device_id, org_id) references public.devices (id, org_id),
  check ((status = 'open') = (closed_at is null)),
  check (status <> 'cancelled' or cancel_reason is not null)
);

create table public.kots (
  id uuid primary key,
  org_id uuid not null,
  outlet_id uuid not null,
  order_id uuid not null,
  device_id uuid not null,
  device_code text not null,
  business_date date not null,
  kot_seq int not null check (kot_seq > 0),
  -- [{ key, itemId, name, variant?, modifiers[], unitPaise, taxRateBp, qty, note? }]
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) > 0),
  version int not null check (version > 0),
  cancelled boolean not null default false,
  -- [{ at, by, reason, approvedBy?, removed[] }]: every change after it was sent.
  changes jsonb not null default '[]' check (jsonb_typeof(changes) = 'array'),
  kitchen_status public.kitchen_status not null default 'new',
  created_by uuid references public.memberships (id) on delete set null,
  created_by_name text not null,
  created_at timestamptz not null,
  preparing_at timestamptz,
  ready_at timestamptz,
  served_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (device_id, business_date, kot_seq),
  foreign key (order_id, org_id) references public.running_orders (id, org_id) on delete cascade,
  foreign key (outlet_id, org_id) references public.outlets (id, org_id),
  foreign key (device_id, org_id) references public.devices (id, org_id)
);

create index running_orders_org_id_idx on public.running_orders (org_id);
create index running_orders_outlet_status_idx on public.running_orders (outlet_id, status, opened_at);
create index running_orders_created_at_idx on public.running_orders (opened_at);
create index kots_org_id_idx on public.kots (org_id);
create index kots_outlet_created_idx on public.kots (outlet_id, created_at);
create index kots_order_id_idx on public.kots (order_id);

revoke all on public.running_orders, public.kots from anon;
revoke insert, update, delete on public.running_orders, public.kots from authenticated;
alter table public.running_orders enable row level security;
alter table public.kots enable row level security;

create policy "staff read running orders at their outlets" on public.running_orders
  for select to authenticated using (private.can_access_outlet(outlet_id));
create policy "staff read KOTs at their outlets" on public.kots
  for select to authenticated using (private.can_access_outlet(outlet_id));

-- Every counter and kitchen screen at the outlet updates live.
alter publication supabase_realtime add table public.running_orders, public.kots;

-- A paid bill closes the running order it was made from (whichever arrives first).
create function private.close_running_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.running_orders
  set status = 'billed', closed_at = now(), updated_at = now()
  where id = new.id and status = 'open';
  return new;
end;
$$;

create trigger orders_close_running_order
  after insert on public.orders
  for each row execute function private.close_running_order();

-- Who may read or move tickets at an outlet: a registered device there (a counter tablet with its
-- key, or a personal phone with its owner's login), or anyone signed in who works there.
create function private.check_outlet_access(p_outlet uuid, p_device uuid, p_secret text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_device public.devices;
begin
  if p_device is not null then
    v_device := private.authorised_device(p_device, p_secret);
    if v_device.outlet_id <> p_outlet then
      raise exception 'This device works for another outlet.' using errcode = '42501';
    end if;
  elsif not private.can_access_outlet(p_outlet) then
    raise exception 'You don''t work at this outlet.' using errcode = '42501';
  end if;
end;
$$;

-- A member of this business, or null. Names on tickets are copied, so a missing member is fine.
create function private.member_of(p_org uuid, p_membership text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.memberships where id = p_membership::uuid and org_id = p_org;
$$;

-- p: { deviceId, order: RunningOrderHeader, kots: Kot[] } (see @repo/pos-core kot.ts).
-- Idempotent: the same snapshot again changes nothing; older versions are ignored.
create function public.save_running_order(p jsonb, p_secret text default null)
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
      cancel_reason, opened_by, opened_by_name, opened_at, rev, closed_at
    ) values (
      v_id, v_device.org_id, v_device.outlet_id, (v_order ->> 'deviceId')::uuid,
      v_order ->> 'orderType', nullif(trim(v_order ->> 'table'), ''), v_order ->> 'customerPhone',
      v_status, case when v_status = 'cancelled' then coalesce(v_order ->> 'cancelReason', 'Cancelled') end,
      private.member_of(v_device.org_id, v_order -> 'openedBy' ->> 'membershipId'),
      v_order -> 'openedBy' ->> 'name', (v_order ->> 'openedAt')::timestamptz,
      greatest(coalesce((v_order ->> 'rev')::int, 1), 1),
      case when v_status <> 'open' then now() end
    );
  elsif v_existing.status = 'open' and (v_order ->> 'rev')::int > v_existing.rev then
    update public.running_orders set
      order_type = v_order ->> 'orderType',
      table_label = nullif(trim(v_order ->> 'table'), ''),
      customer_phone = v_order ->> 'customerPhone',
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
      update public.kots set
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

-- The kitchen moves a ticket along: p { kotId, status, deviceId? }. Going back a step is allowed
-- (a wrong tap); the times of later steps are cleared.
create function public.set_kot_status(p jsonb, p_secret text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kot public.kots;
  v_status public.kitchen_status := (p ->> 'status')::public.kitchen_status;
begin
  select * into v_kot from public.kots where id = (p ->> 'kotId')::uuid for update;
  if v_kot.id is null then
    raise exception 'That KOT doesn''t exist.' using errcode = '22023';
  end if;
  perform private.check_outlet_access(v_kot.outlet_id, (p ->> 'deviceId')::uuid, p_secret);
  if v_kot.cancelled then
    raise exception 'That KOT was cancelled.' using errcode = '22023';
  end if;
  update public.kots set
    kitchen_status = v_status,
    preparing_at = case when v_status >= 'preparing' then coalesce(preparing_at, now()) end,
    ready_at = case when v_status >= 'ready' then coalesce(ready_at, now()) end,
    served_at = case when v_status >= 'served' then coalesce(served_at, now()) end,
    updated_at = now()
  where id = v_kot.id;
  return jsonb_build_object('id', v_kot.id, 'status', v_status);
end;
$$;

-- What the outlet's counters and kitchen see: open orders, and the last day's orders whose
-- tickets are still in the kitchen or were finished in the last two hours. Each with its tickets.
create function public.outlet_live(p_outlet uuid, p_device uuid default null, p_secret text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.check_outlet_access(p_outlet, p_device, p_secret);
  return coalesce((
    select jsonb_agg(o.doc order by o.opened_at)
    from (
      select r.opened_at, jsonb_build_object(
        'id', r.id, 'outletId', r.outlet_id, 'deviceId', r.device_id, 'orderType', r.order_type,
        'table', r.table_label, 'customerPhone', r.customer_phone, 'openedAt', r.opened_at,
        'openedBy', jsonb_build_object('membershipId', r.opened_by, 'name', r.opened_by_name),
        'status', r.status, 'cancelReason', r.cancel_reason, 'rev', r.rev,
        'billNumber', (select b.bill_number from public.orders b where b.id = r.id),
        'kots', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', k.id, 'orderId', k.order_id, 'deviceId', k.device_id, 'deviceCode', k.device_code,
            'outletId', k.outlet_id, 'businessDate', k.business_date, 'seq', k.kot_seq,
            'createdAt', k.created_at,
            'createdBy', jsonb_build_object('membershipId', k.created_by, 'name', k.created_by_name),
            'items', k.items, 'version', k.version, 'cancelled', k.cancelled, 'changes', k.changes,
            'kitchenStatus', k.kitchen_status, 'readyAt', k.ready_at, 'servedAt', k.served_at
          ) order by k.created_at)
          from public.kots k where k.order_id = r.id
        ), '[]')
      ) as doc
      from public.running_orders r
      where r.outlet_id = p_outlet
        and (
          r.status = 'open'
          or (r.opened_at > now() - interval '24 hours' and exists (
            select 1 from public.kots k
            where k.order_id = r.id and not k.cancelled
              and (k.kitchen_status <> 'served' or k.served_at > now() - interval '2 hours')
          ))
        )
      order by r.opened_at desc
      limit 200
    ) o
  ), '[]');
end;
$$;

-- The last KOT number this device used on a business day, for a device whose storage was wiped.
create function public.device_last_kot_seq(p_device_id uuid, p_business_date date, p_secret text default null)
returns int
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_device public.devices := private.authorised_device(p_device_id, p_secret);
begin
  return coalesce((
    select max(kot_seq) from public.kots
    where device_id = v_device.id and business_date = p_business_date
  ), 0);
end;
$$;

revoke all on function private.close_running_order, private.check_outlet_access, private.member_of
  from public, anon, authenticated;
grant execute on function public.save_running_order, public.set_kot_status, public.outlet_live,
  public.device_last_kot_seq to anon, authenticated;
