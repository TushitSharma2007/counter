-- Imprint: the rotating stamp QR (LOYALTY_SPEC §5.2) and the merchant console (§6.6).
--
-- A QR screen is a stamp point of kind qr_rotating. Staff pair a device to it once with an
-- 8-character code (10 minutes, single use); the device gets a secret and from then on makes a
-- new code every 30 seconds by itself. The loyalty-stamp function checks the code's signature
-- and step (@repo/loyalty-core qr.ts), then opens an intent here like any tap. Each code works
-- once per customer. Pairing again replaces the secret, which cuts off the old device.
--
-- The console reads its customers and recent activity through the two staff functions at the end.

alter table public.loyalty_stamp_points drop constraint loyalty_stamp_points_kind_check;
alter table public.loyalty_stamp_points add constraint loyalty_stamp_points_kind_check
  check (kind in ('nfc_basic', 'qr_static', 'qr_rotating'));
alter table public.loyalty_stamp_points add column display_paired_at timestamptz;
comment on column public.loyalty_stamp_points.display_paired_at is
  'QR screens: when a device was last paired to show it (null = none).';

alter table public.loyalty_intents drop constraint loyalty_intents_method_check;
alter table public.loyalty_intents add constraint loyalty_intents_method_check
  check (method in ('nfc_basic', 'qr_static', 'qr_rotating'));
-- The QR code's 30-second step: one claim per customer per code.
alter table public.loyalty_intents add column qr_step bigint;
create unique index loyalty_intents_qr_once_idx on public.loyalty_intents (stamp_point_id, qr_step, claimed_by)
  where qr_step is not null and claimed_by is not null;
create index loyalty_intents_claimed_by_idx on public.loyalty_intents (claimed_by, created_at)
  where claimed_by is not null;

-- Server-only: the secret each QR screen signs with, and the pairing code waiting to be used.
create table public.loyalty_display_keys (
  stamp_point_id uuid primary key references public.loyalty_stamp_points (id) on delete cascade,
  org_id uuid not null references public.orgs (id) on delete cascade,
  -- 32 random bytes, base64url. Only the paired device and the loyalty-stamp function know it.
  secret text check (secret ~ '^[A-Za-z0-9_-]{43}$'),
  pair_code_hash text,
  pair_code_expires_at timestamptz,
  paired_at timestamptz,
  created_at timestamptz not null default now()
);
create index loyalty_display_keys_org_id_idx on public.loyalty_display_keys (org_id);
create index loyalty_display_keys_created_at_idx on public.loyalty_display_keys (created_at);
create unique index loyalty_display_keys_code_idx on public.loyalty_display_keys (pair_code_hash)
  where pair_code_hash is not null;
alter table public.loyalty_display_keys enable row level security;
-- No policies: nobody reads it from the app; the service role does.
revoke all on public.loyalty_display_keys from anon, authenticated;

-- QR screens get a friendlier default name; NFC stamps keep their write password.
create or replace function public.loyalty_add_stamp_point(p_outlet uuid, p_kind text, p_label text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_outlet public.outlets := private.runs_outlet(p_outlet);
  v_point public.loyalty_stamp_points;
begin
  if p_kind not in ('nfc_basic', 'qr_rotating') then
    raise exception 'Add an NFC stamp or a QR screen.' using errcode = '22023';
  end if;
  insert into public.loyalty_stamp_points (org_id, outlet_id, kind, label, token, tag_password)
  values (v_outlet.org_id, v_outlet.id, p_kind, trim(p_label), private.loyalty_token(),
          case when p_kind = 'nfc_basic' then upper(encode(extensions.gen_random_bytes(4), 'hex')) end)
  returning * into v_point;
  if p_kind = 'qr_rotating' then
    insert into public.loyalty_display_keys (stamp_point_id, org_id) values (v_point.id, v_point.org_id);
  end if;
  return jsonb_build_object('id', v_point.id, 'token', v_point.token, 'kind', v_point.kind,
    'tagPassword', v_point.tag_password);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Pairing a QR screen
-- ---------------------------------------------------------------------------------------------

-- Owners and managers of the outlet: a code to type on the device that will show the QR.
create function public.loyalty_display_code(p_point uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_point public.loyalty_stamp_points;
  v_code text := private.loyalty_code() || substr(private.loyalty_code(), 1, 2);
begin
  select * into v_point from public.loyalty_stamp_points where id = p_point;
  if v_point.id is null then
    raise exception 'No such QR screen.' using errcode = '22023';
  end if;
  perform private.runs_outlet(v_point.outlet_id);
  if v_point.kind <> 'qr_rotating' or not v_point.is_active then
    raise exception 'Switch this QR screen on first.' using errcode = '22023';
  end if;
  insert into public.loyalty_display_keys (stamp_point_id, org_id, pair_code_hash, pair_code_expires_at)
  values (v_point.id, v_point.org_id, encode(extensions.digest(v_code, 'sha256'), 'hex'),
          now() + interval '10 minutes')
  on conflict (stamp_point_id) do update
    set pair_code_hash = excluded.pair_code_hash, pair_code_expires_at = excluded.pair_code_expires_at;
  return jsonb_build_object('code', v_code, 'expiresAt', now() + interval '10 minutes');
end;
$$;

-- Owners and managers: stop a device showing the QR (its codes stop working at once).
create function public.loyalty_unpair_display(p_point uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_point public.loyalty_stamp_points;
begin
  select * into v_point from public.loyalty_stamp_points where id = p_point;
  if v_point.id is null then
    raise exception 'No such QR screen.' using errcode = '22023';
  end if;
  perform private.runs_outlet(v_point.outlet_id);
  update public.loyalty_display_keys
  set secret = null, paired_at = null, pair_code_hash = null, pair_code_expires_at = null
  where stamp_point_id = p_point;
  update public.loyalty_stamp_points set display_paired_at = null where id = p_point;
end;
$$;
grant execute on function public.loyalty_display_code, public.loyalty_unpair_display to authenticated;

-- Service role (the loyalty-stamp function's "pair" action): the device typed a code. A new
-- secret replaces any old one. p: { code }
create function public.loyalty_pair_display(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key public.loyalty_display_keys;
  v_point public.loyalty_stamp_points;
  v_secret text := translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
begin
  select * into v_key from public.loyalty_display_keys
  where pair_code_hash = encode(extensions.digest(upper(trim(coalesce(p ->> 'code', ''))), 'sha256'), 'hex')
    and pair_code_expires_at > now()
  for update;
  if v_key.stamp_point_id is null then
    return jsonb_build_object('error', 'bad_code');
  end if;
  select * into v_point from public.loyalty_stamp_points where id = v_key.stamp_point_id;
  if not v_point.is_active then
    return jsonb_build_object('error', 'bad_code');
  end if;
  update public.loyalty_display_keys
  set secret = v_secret, paired_at = now(), pair_code_hash = null, pair_code_expires_at = null
  where stamp_point_id = v_key.stamp_point_id;
  update public.loyalty_stamp_points set display_paired_at = now() where id = v_point.id;
  insert into public.loyalty_events (org_id, type, payload)
  values (v_point.org_id, 'display.paired', jsonb_build_object('stampPointId', v_point.id));
  return jsonb_build_object(
    'pointId', v_point.id,
    'secret', v_secret,
    'label', v_point.label,
    'outletId', v_point.outlet_id,
    'outlet', (select name from public.outlets where id = v_point.outlet_id),
    'merchant', (select name from public.orgs where id = v_point.org_id),
    'slug', (select slug from public.orgs where id = v_point.org_id),
    'serverTime', floor(extract(epoch from clock_timestamp()) * 1000));
end;
$$;

-- Service role: the secret to check a scanned code against (null when not paired or switched off).
create function public.loyalty_display_secret(p_point uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select k.secret from public.loyalty_display_keys k
  join public.loyalty_stamp_points sp on sp.id = k.stamp_point_id
  where k.stamp_point_id = p_point and sp.is_active and sp.kind = 'qr_rotating';
$$;

-- Service role: a genuine, current code was scanned (the function checked it). p: { pointId, step, ip, ua }
create function public.loyalty_open_qr_intent(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_point public.loyalty_stamp_points;
  v_intent uuid;
begin
  select * into v_point from public.loyalty_stamp_points where id = (p ->> 'pointId')::uuid;
  if v_point.id is null or not v_point.is_active or v_point.kind <> 'qr_rotating' then
    return jsonb_build_object('error', 'unknown_stamp');
  end if;
  insert into public.loyalty_intents (org_id, outlet_id, stamp_point_id, method, expires_at, ip, ua, qr_step)
  values (v_point.org_id, v_point.outlet_id, v_point.id, 'qr_rotating', now() + interval '15 minutes',
          left(p ->> 'ip', 64), left(p ->> 'ua', 300), (p ->> 'step')::bigint)
  returning id into v_intent;
  insert into public.loyalty_events (org_id, type, payload)
  values (v_point.org_id, 'scan', jsonb_build_object('stampPointId', v_point.id, 'step', p ->> 'step',
          'ip', p ->> 'ip'));
  return jsonb_build_object('intentId', v_intent,
    'slug', (select slug from public.orgs where id = v_point.org_id));
end;
$$;

revoke all on function public.loyalty_pair_display, public.loyalty_display_secret,
  public.loyalty_open_qr_intent from public, anon, authenticated;
grant execute on function public.loyalty_pair_display, public.loyalty_display_secret,
  public.loyalty_open_qr_intent to service_role;

-- Claiming: one stamp per customer per QR code, however many times they scan it.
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

select pg_temp.patch('public.loyalty_begin_claim(jsonb)',
  $$  if v_intent.expires_at < now() then$$,
  $$  if v_intent.qr_step is not null and exists (
       select 1 from public.loyalty_intents x
       where x.stamp_point_id = v_intent.stamp_point_id and x.qr_step = v_intent.qr_step
         and x.claimed_by = v_me.id) then
    return jsonb_build_object('error', 'already_used');
  end if;
  if v_intent.expires_at < now() then$$);

-- ---------------------------------------------------------------------------------------------
-- The merchant console
-- ---------------------------------------------------------------------------------------------

-- Cardholders at the outlets the caller runs, most recently stamped first. Search matches a
-- name or the end of a number. p_outlet null = all of them.
create function public.loyalty_cardholders(p_org uuid, p_search text, p_limit int, p_offset int, p_outlet uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_search text := nullif(trim(coalesce(p_search, '')), '');
begin
  if not private.has_org_role(p_org, '{owner,manager}') then
    raise exception 'Only owners and managers see the customer list.' using errcode = '42501';
  end if;
  return (
    with mine as (
      select c.*, cu.name, o.name as outlet
      from public.loyalty_cards c
      join public.loyalty_customers cu on cu.id = c.customer_id
      join public.outlets o on o.id = c.outlet_id
      where c.org_id = p_org
        and (p_outlet is null or c.outlet_id = p_outlet)
        and private.can_access_outlet(c.outlet_id)
        and (v_search is null or cu.name ilike '%' || v_search || '%' or c.phone like '%' || v_search)
    )
    select jsonb_build_object(
      'total', (select count(*) from mine),
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
          'cardId', m.id, 'outletId', m.outlet_id, 'outlet', m.outlet, 'name', m.name,
          'phone', m.phone, 'stamps', m.stamps, 'lifetimeStamps', m.lifetime_stamps,
          'lastStampAt', m.last_stamp_at, 'createdAt', m.created_at,
          'rewardsWaiting', (select count(*) from public.loyalty_rewards r
                             where r.card_id = m.id and r.status = 'available'
                               and (r.expires_at is null or r.expires_at > now())))
          order by m.last_stamp_at desc nulls last, m.created_at desc)
        from (select * from mine order by last_stamp_at desc nulls last, created_at desc
              limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) m
      ), '[]'::jsonb)));
  end;
$$;

-- What happened lately at the outlets the caller runs: every stamp asked for (given, waiting or
-- refused, with the reason), and two things worth a look (LOYALTY_SPEC §6): customers refused
-- again and again, and one phone or network used by several customers.
create function public.loyalty_activity(p_org uuid, p_days int)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 7), 1), 90));
begin
  if not private.has_org_role(p_org, '{owner,manager}') then
    raise exception 'Only owners and managers see loyalty activity.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'recent', coalesce((
      select jsonb_agg(x.j order by x.at desc)
      from (
        select s.created_at as at, jsonb_build_object(
          'id', s.id, 'at', s.created_at, 'outlet', o.name, 'name', cu.name, 'phone', c.phone,
          'method', s.method, 'status', s.status, 'count', s.count, 'reason', s.reason,
          'decidedBy', p.full_name) as j
        from public.loyalty_stamps s
        join public.loyalty_cards c on c.id = s.card_id
        join public.loyalty_customers cu on cu.id = s.customer_id
        join public.outlets o on o.id = s.outlet_id
        left join public.memberships m on m.id = s.decided_by
        left join public.profiles p on p.id = m.user_id
        where s.org_id = p_org and s.created_at >= v_since and private.can_access_outlet(s.outlet_id)
        order by s.created_at desc
        limit 100
      ) x
    ), '[]'::jsonb),
    'refused', coalesce((
      select jsonb_agg(jsonb_build_object('name', r.name, 'phone', r.phone, 'count', r.n, 'lastAt', r.last_at)
             order by r.n desc)
      from (
        select cu.name, c.phone, count(*) as n, max(s.created_at) as last_at
        from public.loyalty_stamps s
        join public.loyalty_cards c on c.id = s.card_id
        join public.loyalty_customers cu on cu.id = s.customer_id
        where s.org_id = p_org and s.created_at >= v_since and s.status = 'rejected'
          and private.can_access_outlet(s.outlet_id)
        group by cu.name, c.phone
        having count(*) >= 3
        order by count(*) desc
        limit 20
      ) r
    ), '[]'::jsonb),
    'shared', coalesce((
      select jsonb_agg(jsonb_build_object('customers', d.names, 'count', d.n, 'lastAt', d.last_at)
             order by d.n desc)
      from (
        select array_agg(distinct cu.name) as names, count(distinct i.claimed_by) as n,
               max(i.created_at) as last_at
        from public.loyalty_intents i
        join public.loyalty_customers cu on cu.id = i.claimed_by
        where i.org_id = p_org and i.created_at >= v_since and coalesce(i.ip, '') <> ''
          and private.can_access_outlet(i.outlet_id)
        group by i.ip, i.ua
        having count(distinct i.claimed_by) >= 3
        order by count(distinct i.claimed_by) desc
        limit 20
      ) d
    ), '[]'::jsonb));
end;
$$;
grant execute on function public.loyalty_cardholders, public.loyalty_activity to authenticated;
