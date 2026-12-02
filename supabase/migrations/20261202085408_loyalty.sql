-- Imprint, the loyalty card (CLAUDE.md §6, docs/LOYALTY_SPEC.md). Pilot scope: basic NFC tags
-- (NTAG215, UID + counter mirror) and static QR codes, with stamps approved by a matching bill or
-- by the counter. Tables live in public with a loyalty_ prefix (the API serves only public).
--
-- A merchant is a business (orgs); its slug is the card's address (/c/<slug>). Customers are
-- Supabase users (quick start: anonymous sign-in plus name and phone). Every stamp, reward and
-- card change goes through security definer RPCs; customers only read their own rows.

create table public.loyalty_programs (
  org_id uuid primary key references public.orgs (id) on delete cascade,
  -- A Program from @repo/loyalty-core (validated there).
  rules jsonb not null,
  -- bill_match: auto when the customer's number is on a bill at that outlet in the last N
  -- minutes, otherwise the counter approves. staff_approval: the counter approves every stamp.
  -- automatic: only for secure tags (not in the pilot), never for basic tags or static QR.
  stamp_mode text not null default 'bill_match' check (stamp_mode in ('bill_match', 'staff_approval', 'automatic')),
  bill_match_minutes smallint not null default 15 check (bill_match_minutes between 1 and 120),
  is_active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.loyalty_customers (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  phone text not null check (phone ~ '^[6-9][0-9]{9}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.loyalty_cards (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs (id) on delete cascade,
  customer_id uuid not null references public.loyalty_customers (id) on delete cascade,
  -- One phone number, one cardholder per merchant (it isn't verified yet, CLAUDE.md §7).
  phone text not null,
  stamps int not null default 0 check (stamps >= 0),
  points int not null default 0 check (points >= 0),
  lifetime_stamps int not null default 0,
  welcome_given boolean not null default false,
  last_stamp_at timestamptz,
  -- Bumped on every change, so two claims can't both apply to the same card state.
  version int not null default 0,
  created_at timestamptz not null default now(),
  unique (org_id, customer_id),
  unique (org_id, phone),
  unique (id, org_id)
);
create index loyalty_cards_org_id_idx on public.loyalty_cards (org_id);
create index loyalty_cards_created_at_idx on public.loyalty_cards (created_at);

create table public.loyalty_stamp_points (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  outlet_id uuid not null,
  kind text not null check (kind in ('nfc_basic', 'qr_static')),
  label text not null check (length(trim(label)) between 1 and 40),
  -- The t= token on the tag, or the static QR's id. Random; not a secret on basic tags.
  token text not null unique,
  tag_uid text,
  last_counter int,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (outlet_id, org_id) references public.outlets (id, org_id)
);
create index loyalty_stamp_points_org_id_idx on public.loyalty_stamp_points (org_id);
create index loyalty_stamp_points_outlet_id_idx on public.loyalty_stamp_points (outlet_id);

create table public.loyalty_intents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  outlet_id uuid not null,
  stamp_point_id uuid not null references public.loyalty_stamp_points (id) on delete cascade,
  method text not null check (method in ('nfc_basic', 'qr_static')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  claimed_by uuid references public.loyalty_customers (id) on delete set null,
  claimed_at timestamptz,
  ip text,
  ua text
);
create index loyalty_intents_created_at_idx on public.loyalty_intents (created_at);

create table public.loyalty_stamps (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  outlet_id uuid not null,
  card_id uuid not null,
  customer_id uuid not null references public.loyalty_customers (id) on delete cascade,
  -- One intent (one tap or scan), at most one stamp.
  intent_id uuid unique references public.loyalty_intents (id) on delete set null,
  method text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  count int not null default 0,
  -- Why it was approved or refused, in words for the customer and the counter.
  reason text,
  -- One bill, one stamp.
  pos_order_id uuid unique,
  decided_by uuid references public.memberships (id) on delete set null,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  foreign key (card_id, org_id) references public.loyalty_cards (id, org_id) on delete cascade,
  foreign key (outlet_id, org_id) references public.outlets (id, org_id)
);
create index loyalty_stamps_org_id_idx on public.loyalty_stamps (org_id);
create index loyalty_stamps_outlet_status_idx on public.loyalty_stamps (outlet_id, status);
create index loyalty_stamps_card_idx on public.loyalty_stamps (card_id, created_at);
create index loyalty_stamps_created_at_idx on public.loyalty_stamps (created_at);

create table public.loyalty_rewards (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  card_id uuid not null,
  customer_id uuid not null references public.loyalty_customers (id) on delete cascade,
  tier_index int,
  title text not null,
  reward jsonb not null,
  status text not null default 'available' check (status in ('available', 'redeemed', 'expired')),
  -- Six characters the cashier types (no look-alikes); unique per merchant while available.
  code text not null,
  unlocked_at timestamptz not null default now(),
  expires_at timestamptz,
  redeemed_at timestamptz,
  redeemed_by uuid references public.memberships (id) on delete set null,
  redeemed_outlet_id uuid,
  foreign key (card_id, org_id) references public.loyalty_cards (id, org_id) on delete cascade
);
create unique index loyalty_rewards_code_idx on public.loyalty_rewards (org_id, code) where status = 'available';
create index loyalty_rewards_card_idx on public.loyalty_rewards (card_id);
create index loyalty_rewards_org_id_idx on public.loyalty_rewards (org_id);

create table public.loyalty_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs (id) on delete cascade,
  type text not null,
  payload jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index loyalty_events_org_created_idx on public.loyalty_events (org_id, created_at);

-- ---------------------------------------------------------------------------------------------
-- Access: customers read their own; staff read their business's; all writes through RPCs.
-- ---------------------------------------------------------------------------------------------

revoke all on public.loyalty_programs, public.loyalty_customers, public.loyalty_cards,
  public.loyalty_stamp_points, public.loyalty_intents, public.loyalty_stamps, public.loyalty_rewards,
  public.loyalty_events from anon;
revoke insert, update, delete on public.loyalty_programs, public.loyalty_customers, public.loyalty_cards,
  public.loyalty_stamp_points, public.loyalty_intents, public.loyalty_stamps, public.loyalty_rewards,
  public.loyalty_events from authenticated;
revoke all on public.loyalty_intents from authenticated;

alter table public.loyalty_programs enable row level security;
alter table public.loyalty_customers enable row level security;
alter table public.loyalty_cards enable row level security;
alter table public.loyalty_stamp_points enable row level security;
alter table public.loyalty_intents enable row level security;
alter table public.loyalty_stamps enable row level security;
alter table public.loyalty_rewards enable row level security;
alter table public.loyalty_events enable row level security;

create policy "members read their program" on public.loyalty_programs
  for select to authenticated using (private.is_org_member(org_id));
create policy "customers read themselves" on public.loyalty_customers
  for select to authenticated using (id = (select auth.uid()));
create policy "customers read their cards, staff their business's" on public.loyalty_cards
  for select to authenticated
  using (customer_id = (select auth.uid()) or private.has_org_role(org_id, '{owner,manager}'));
create policy "owners and managers read stamp points" on public.loyalty_stamp_points
  for select to authenticated using (private.has_org_role(org_id, '{owner,manager}'));
create policy "customers read their stamps, staff their outlets'" on public.loyalty_stamps
  for select to authenticated
  using (customer_id = (select auth.uid()) or private.can_access_outlet(outlet_id));
create policy "customers read their rewards, staff their business's" on public.loyalty_rewards
  for select to authenticated
  using (customer_id = (select auth.uid()) or private.is_org_member(org_id));
create policy "owners read loyalty events" on public.loyalty_events
  for select to authenticated using (private.has_org_role(org_id, '{owner}'));

-- Live: the customer's page waits for approval; the counter sees new requests.
alter publication supabase_realtime add table public.loyalty_stamps;

-- ---------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------

create function private.loyalty_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + (b % 31), 1), '')
  from (select get_byte(extensions.gen_random_bytes(6), i) as b from generate_series(0, 5) i) x;
$$;

create function private.loyalty_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select translate(rtrim(encode(extensions.gen_random_bytes(16), 'base64'), '='), '+/', '-_');
$$;

revoke all on function private.loyalty_code, private.loyalty_token from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Customer side (authenticated, including anonymous quick-start users)
-- ---------------------------------------------------------------------------------------------

-- The card page: the merchant, its program, and (when signed in) the customer's card.
create function public.loyalty_card(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org public.orgs;
  v_program public.loyalty_programs;
  v_me public.loyalty_customers;
  v_card public.loyalty_cards;
begin
  select * into v_org from public.orgs where slug = p_slug;
  if v_org.id is null then
    return null;
  end if;
  select * into v_program from public.loyalty_programs where org_id = v_org.id and is_active;
  select * into v_me from public.loyalty_customers where id = (select auth.uid());
  if v_me.id is not null then
    select * into v_card from public.loyalty_cards where org_id = v_org.id and customer_id = v_me.id;
  end if;
  return jsonb_build_object(
    'merchant', jsonb_build_object('name', v_org.name, 'slug', v_org.slug,
      'outlets', coalesce((select jsonb_agg(jsonb_build_object('name', o.name, 'city', o.city) order by o.name)
                           from public.outlets o where o.org_id = v_org.id and o.is_active), '[]'::jsonb)),
    'program', case when v_program.org_id is null then null else v_program.rules end,
    'me', case when v_me.id is null then null else jsonb_build_object('name', v_me.name, 'phone', v_me.phone) end,
    'card', case when v_card.id is null then null else jsonb_build_object(
      'id', v_card.id, 'stamps', v_card.stamps, 'points', v_card.points,
      'lifetimeStamps', v_card.lifetime_stamps, 'lastStampAt', v_card.last_stamp_at) end,
    'rewards', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'code', r.code,
                                          'expiresAt', r.expires_at, 'unlockedAt', r.unlocked_at)
                       order by r.unlocked_at)
      from public.loyalty_rewards r
      where r.card_id = v_card.id and r.status = 'available'
        and (r.expires_at is null or r.expires_at > now())
    ), '[]'::jsonb),
    'pending', (
      select jsonb_build_object('id', s.id, 'createdAt', s.created_at)
      from public.loyalty_stamps s
      where s.card_id = v_card.id and s.status = 'pending' and s.created_at > now() - interval '12 hours'
      order by s.created_at desc limit 1
    )
  );
end;
$$;
grant execute on function public.loyalty_card to anon, authenticated;

-- First time: name and phone.
create function public.loyalty_save_profile(p_name text, p_phone text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  if p_phone !~ '^[6-9][0-9]{9}$' then
    raise exception 'Use a 10-digit mobile number.' using errcode = '22023';
  end if;
  insert into public.loyalty_customers (id, name, phone)
  values ((select auth.uid()), trim(p_name), p_phone)
  on conflict (id) do update set name = excluded.name, phone = excluded.phone, updated_at = now();
  -- Their existing cards follow the new number, unless another cardholder already has it there.
  update public.loyalty_cards set phone = p_phone where customer_id = (select auth.uid());
end;
$$;
grant execute on function public.loyalty_save_profile to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Staff side
-- ---------------------------------------------------------------------------------------------

-- Requests waiting at the outlets the caller works at, newest first, with the customer's name.
create function public.loyalty_queue(p_org uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id, 'outletId', s.outlet_id, 'outletName', o.name, 'createdAt', s.created_at,
    'name', c.name, 'phone', c.phone, 'stamps', k.stamps, 'method', s.method
  ) order by s.created_at desc), '[]'::jsonb)
  from public.loyalty_stamps s
  join public.loyalty_customers c on c.id = s.customer_id
  join public.loyalty_cards k on k.id = s.card_id
  join public.outlets o on o.id = s.outlet_id
  where s.org_id = p_org and s.status = 'pending'
    and s.created_at > now() - interval '12 hours'
    and private.can_access_outlet(s.outlet_id);
$$;
grant execute on function public.loyalty_queue to authenticated;

-- The membership of a staff member who may decide this stamp (at an outlet they work at).
create function public.loyalty_staff_for_stamp(p_stamp uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_stamp public.loyalty_stamps;
  v_member uuid;
begin
  select * into v_stamp from public.loyalty_stamps where id = p_stamp;
  if v_stamp.id is null or not private.can_access_outlet(v_stamp.outlet_id) then
    raise exception 'Not a stamp at your outlet.' using errcode = '42501';
  end if;
  select id into v_member from public.memberships
  where org_id = v_stamp.org_id and user_id = (select auth.uid()) and is_active;
  return v_member;
end;
$$;
grant execute on function public.loyalty_staff_for_stamp to authenticated;

-- Confirm a reward by its code, at an outlet the caller works at. Atomic: a code works once.
create function public.loyalty_redeem(p_org uuid, p_outlet uuid, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reward public.loyalty_rewards;
  v_member uuid;
begin
  if not private.can_access_outlet(p_outlet) then
    raise exception 'You don''t work at that outlet.' using errcode = '42501';
  end if;
  select id into v_member from public.memberships
  where org_id = p_org and user_id = (select auth.uid()) and is_active;
  select * into v_reward from public.loyalty_rewards
  where org_id = p_org and code = upper(trim(p_code)) and status = 'available'
  for update;
  if v_reward.id is null then
    raise exception 'No reward with that code. Check it, or it may be used already.' using errcode = '22023';
  end if;
  if v_reward.expires_at is not null and v_reward.expires_at < now() then
    update public.loyalty_rewards set status = 'expired' where id = v_reward.id;
    raise exception 'That reward has expired.' using errcode = '22023';
  end if;
  update public.loyalty_rewards
  set status = 'redeemed', redeemed_at = now(), redeemed_by = v_member, redeemed_outlet_id = p_outlet
  where id = v_reward.id;
  insert into public.loyalty_events (org_id, type, payload)
  values (p_org, 'reward.redeemed', jsonb_build_object('rewardId', v_reward.id, 'code', v_reward.code,
          'outletId', p_outlet, 'by', v_member));
  return jsonb_build_object('title', v_reward.title, 'reward', v_reward.reward,
    'customer', (select name from public.loyalty_customers where id = v_reward.customer_id));
end;
$$;
grant execute on function public.loyalty_redeem to authenticated;

-- Owners set up the program.
create function public.loyalty_save_program(p_org uuid, p_rules jsonb, p_stamp_mode text, p_bill_match_minutes int)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.has_org_role(p_org, '{owner}') then
    raise exception 'Only the owner sets up the loyalty card.' using errcode = '42501';
  end if;
  if p_stamp_mode = 'automatic' then
    raise exception 'Automatic stamps need secure tags; basic tags use bill match or counter approval.'
      using errcode = '22023';
  end if;
  insert into public.loyalty_programs (org_id, rules, stamp_mode, bill_match_minutes)
  values (p_org, p_rules, p_stamp_mode, p_bill_match_minutes)
  on conflict (org_id) do update set rules = excluded.rules, stamp_mode = excluded.stamp_mode,
    bill_match_minutes = excluded.bill_match_minutes, is_active = true, updated_at = now();
end;
$$;
grant execute on function public.loyalty_save_program to authenticated;

-- Owners and managers add a stamp (an NFC tag or a printed QR) at an outlet they run.
create function public.loyalty_add_stamp_point(p_outlet uuid, p_kind text, p_label text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_outlet public.outlets := private.runs_outlet(p_outlet);
  v_point public.loyalty_stamp_points;
begin
  insert into public.loyalty_stamp_points (org_id, outlet_id, kind, label, token)
  values (v_outlet.org_id, v_outlet.id, p_kind, trim(p_label), private.loyalty_token())
  returning * into v_point;
  return jsonb_build_object('id', v_point.id, 'token', v_point.token, 'kind', v_point.kind);
end;
$$;

create function public.loyalty_set_stamp_point_active(p_point uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_point public.loyalty_stamp_points;
begin
  select * into v_point from public.loyalty_stamp_points where id = p_point;
  perform private.runs_outlet(v_point.outlet_id);
  -- Switching a tag back on (or a replacement tag) re-learns its UID on the next tap.
  update public.loyalty_stamp_points
  set is_active = p_active, tag_uid = case when p_active then null else tag_uid end,
      last_counter = case when p_active then null else last_counter end
  where id = p_point;
end;
$$;
grant execute on function public.loyalty_add_stamp_point, public.loyalty_set_stamp_point_active to authenticated;

-- ---------------------------------------------------------------------------------------------
-- The stamping engine's database half (service role only: called by the loyalty-stamp function,
-- which runs the rules from @repo/loyalty-core in between).
-- ---------------------------------------------------------------------------------------------

-- A tap or scan: check the tag (UID, counter only going up) and open a single-use intent.
-- p: { token, uid?, counter?, ip, ua }
create function public.loyalty_open_intent(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_point public.loyalty_stamp_points;
  v_intent uuid;
  v_counter int := (p ->> 'counter')::int;
begin
  select * into v_point from public.loyalty_stamp_points where token = p ->> 'token' for update;
  if v_point.id is null or not v_point.is_active then
    return jsonb_build_object('error', 'unknown_stamp');
  end if;
  if v_point.kind = 'nfc_basic' then
    if p ->> 'uid' is null then
      return jsonb_build_object('error', 'not_a_tap');
    end if;
    if v_point.tag_uid is not null and v_point.tag_uid <> upper(p ->> 'uid') then
      return jsonb_build_object('error', 'wrong_tag');
    end if;
    if v_point.last_counter is not null and v_counter <= v_point.last_counter then
      return jsonb_build_object('error', 'already_used');
    end if;
    update public.loyalty_stamp_points set tag_uid = upper(p ->> 'uid'), last_counter = v_counter
    where id = v_point.id;
  end if;
  insert into public.loyalty_intents (org_id, outlet_id, stamp_point_id, method, expires_at, ip, ua)
  values (v_point.org_id, v_point.outlet_id, v_point.id, v_point.kind, now() + interval '15 minutes',
          left(p ->> 'ip', 64), left(p ->> 'ua', 300))
  returning id into v_intent;
  insert into public.loyalty_events (org_id, type, payload)
  values (v_point.org_id, 'tap', jsonb_build_object('stampPointId', v_point.id, 'counter', v_counter,
          'ip', p ->> 'ip'));
  return jsonb_build_object('intentId', v_intent,
    'slug', (select slug from public.orgs where id = v_point.org_id));
end;
$$;

-- A signed-in customer claims an intent. Single-use and idempotent: the same customer gets the
-- same stamp back; anyone else gets already_used. Returns everything the rules need.
-- p: { intentId, customerId }
create function public.loyalty_begin_claim(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_intent public.loyalty_intents;
  v_me public.loyalty_customers;
  v_card public.loyalty_cards;
  v_stamp public.loyalty_stamps;
begin
  select * into v_me from public.loyalty_customers where id = (p ->> 'customerId')::uuid;
  if v_me.id is null then
    return jsonb_build_object('error', 'needs_profile');
  end if;
  select * into v_intent from public.loyalty_intents where id = (p ->> 'intentId')::uuid for update;
  if v_intent.id is null then
    return jsonb_build_object('error', 'unknown_intent');
  end if;
  if v_intent.claimed_by is not null then
    if v_intent.claimed_by <> v_me.id then
      return jsonb_build_object('error', 'already_used');
    end if;
    select * into v_stamp from public.loyalty_stamps where intent_id = v_intent.id;
    return jsonb_build_object('repeat', true, 'stamp', to_jsonb(v_stamp),
      'slug', (select slug from public.orgs where id = v_intent.org_id));
  end if;
  if v_intent.expires_at < now() then
    return jsonb_build_object('error', 'expired');
  end if;

  select * into v_card from public.loyalty_cards where org_id = v_intent.org_id and customer_id = v_me.id;
  if v_card.id is null then
    if exists (select 1 from public.loyalty_cards where org_id = v_intent.org_id and phone = v_me.phone) then
      return jsonb_build_object('error', 'phone_taken');
    end if;
    insert into public.loyalty_cards (org_id, customer_id, phone)
    values (v_intent.org_id, v_me.id, v_me.phone)
    returning * into v_card;
  end if;

  -- One open request per card and outlet: a second tap while waiting joins the first.
  select * into v_stamp from public.loyalty_stamps
  where card_id = v_card.id and outlet_id = v_intent.outlet_id and status = 'pending'
    and created_at > now() - interval '12 hours';
  update public.loyalty_intents set claimed_by = v_me.id, claimed_at = now() where id = v_intent.id;
  if v_stamp.id is not null then
    return jsonb_build_object('repeat', true, 'stamp', to_jsonb(v_stamp),
      'slug', (select slug from public.orgs where id = v_intent.org_id));
  end if;

  insert into public.loyalty_stamps (org_id, outlet_id, card_id, customer_id, intent_id, method)
  values (v_intent.org_id, v_intent.outlet_id, v_card.id, v_me.id, v_intent.id, v_intent.method)
  returning * into v_stamp;

  return private.loyalty_context(v_stamp.id);
end;
$$;

-- What the rules engine needs for a stamp: program, card state, and a bill to match.
create function private.loyalty_context(p_stamp uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'stamp', to_jsonb(s),
    'slug', g.slug,
    'program', pr.rules,
    'stampMode', pr.stamp_mode,
    'card', jsonb_build_object(
      'id', c.id, 'version', c.version, 'stamps', c.stamps, 'points', c.points,
      'lifetimeStamps', c.lifetime_stamps, 'welcomeGiven', c.welcome_given,
      'lastStampAt', c.last_stamp_at,
      'lastStampAtByOutlet', coalesce((
        select jsonb_object_agg(x.outlet_id, x.at)
        from (select outlet_id, max(decided_at) as at from public.loyalty_stamps
              where card_id = c.id and status = 'approved' and count > 0 group by outlet_id) x
      ), '{}'::jsonb),
      'stampsToday', coalesce((
        select sum(count) from public.loyalty_stamps
        where card_id = c.id and status = 'approved'
          and (decided_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date
      ), 0)
    ),
    -- A paid bill with this customer's number, at this outlet, recently, not used for a stamp.
    'matchedOrderId', (
      select o.id from public.orders o
      where o.outlet_id = s.outlet_id and o.customer_phone = c.phone and o.status = 'paid'
        and o.created_at > now() - make_interval(mins => coalesce(pr.bill_match_minutes, 15))
        and not exists (select 1 from public.loyalty_stamps x where x.pos_order_id = o.id)
      order by o.created_at desc limit 1
    )
  )
  from public.loyalty_stamps s
  join public.loyalty_cards c on c.id = s.card_id
  join public.orgs g on g.id = s.org_id
  left join public.loyalty_programs pr on pr.org_id = s.org_id and pr.is_active
  where s.id = p_stamp;
$$;

-- The staff side of a pending stamp, for the function to re-run the rules on approval.
create function public.loyalty_stamp_context(p_stamp uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.loyalty_context(p_stamp);
$$;

-- Apply the rules' result in one transaction. Fails with 40001 if the card changed meanwhile
-- (the function then re-reads and tries again).
-- p: { stampId, version, status: 'approved'|'rejected', count, reason?, posOrderId?, decidedBy?,
--      next: { stamps, points, lifetimeStamps, welcomeGiven }, rewards: [{ tierIndex, title, reward, expiresAt }] }
create function public.loyalty_apply(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stamp public.loyalty_stamps;
  v_card public.loyalty_cards;
  v_reward jsonb;
  v_code text;
begin
  select * into v_stamp from public.loyalty_stamps where id = (p ->> 'stampId')::uuid for update;
  if v_stamp.status <> 'pending' then
    return jsonb_build_object('status', v_stamp.status, 'repeat', true);
  end if;

  if p ->> 'status' = 'rejected' then
    update public.loyalty_stamps
    set status = 'rejected', reason = p ->> 'reason', decided_at = now(), decided_by = (p ->> 'decidedBy')::uuid
    where id = v_stamp.id;
    insert into public.loyalty_events (org_id, type, payload)
    values (v_stamp.org_id, 'stamp.rejected', jsonb_build_object('stampId', v_stamp.id, 'reason', p ->> 'reason'));
    return jsonb_build_object('status', 'rejected');
  end if;

  update public.loyalty_cards set
    stamps = (p -> 'next' ->> 'stamps')::int,
    points = (p -> 'next' ->> 'points')::int,
    lifetime_stamps = (p -> 'next' ->> 'lifetimeStamps')::int,
    welcome_given = (p -> 'next' ->> 'welcomeGiven')::boolean,
    last_stamp_at = now(),
    version = version + 1
  where id = v_stamp.card_id and version = (p ->> 'version')::int
  returning * into v_card;
  if v_card.id is null then
    raise exception 'The card changed; try again.' using errcode = '40001';
  end if;

  update public.loyalty_stamps
  set status = 'approved', count = (p ->> 'count')::int, reason = p ->> 'reason', decided_at = now(),
      decided_by = (p ->> 'decidedBy')::uuid, pos_order_id = (p ->> 'posOrderId')::uuid
  where id = v_stamp.id;

  for v_reward in select * from jsonb_array_elements(coalesce(p -> 'rewards', '[]')) loop
    loop
      v_code := private.loyalty_code();
      exit when not exists (select 1 from public.loyalty_rewards
                            where org_id = v_stamp.org_id and code = v_code and status = 'available');
    end loop;
    insert into public.loyalty_rewards (org_id, card_id, customer_id, tier_index, title, reward, code, expires_at)
    values (v_stamp.org_id, v_stamp.card_id, v_stamp.customer_id,
            nullif(v_reward ->> 'tierIndex', 'birthday')::int, v_reward ->> 'title', v_reward -> 'reward',
            v_code, (v_reward ->> 'expiresAt')::timestamptz);
  end loop;

  insert into public.loyalty_events (org_id, type, payload)
  values (v_stamp.org_id, 'stamp.added', jsonb_build_object('stampId', v_stamp.id, 'count', p ->> 'count',
          'cardId', v_card.id, 'stamps', v_card.stamps, 'rewards', jsonb_array_length(coalesce(p -> 'rewards', '[]'))));
  return jsonb_build_object('status', 'approved', 'stamps', v_card.stamps);
end;
$$;

revoke all on function public.loyalty_open_intent, public.loyalty_begin_claim, public.loyalty_stamp_context,
  public.loyalty_apply from public, anon, authenticated;
grant execute on function public.loyalty_open_intent, public.loyalty_begin_claim, public.loyalty_stamp_context,
  public.loyalty_apply to service_role;
revoke all on function private.loyalty_context from public, anon, authenticated;
