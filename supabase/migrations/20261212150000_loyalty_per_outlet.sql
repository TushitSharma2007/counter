-- Imprint, the way the café works (owner, 12 Dec 2026):
-- * The stamp stays at the counter; the operator taps it on the customer's phone. A stamp needs a
--   bill with the customer's number at that outlet in the last few minutes (5 by default): no
--   bill, no stamp. One bill gives one stamp, so there is no gap and no daily cap.
-- * Each outlet runs its own card and may set how many stamps earn the reward. The business's
--   program still says what the reward is.
-- * First tap: instead of typing, the customer confirms the number the cashier just typed
--   ("Is this your number? 98•••••210"), and the card is made from that bill.

-- ---------------------------------------------------------------------------------------------
-- Cards per outlet
-- ---------------------------------------------------------------------------------------------

alter table public.loyalty_cards add column outlet_id uuid;

-- Existing cards (pilot only) go to the outlet they were last stamped at, or the business's first.
update public.loyalty_cards c set outlet_id = coalesce(
  (select s.outlet_id from public.loyalty_stamps s where s.card_id = c.id order by s.created_at desc limit 1),
  (select o.id from public.outlets o where o.org_id = c.org_id and not o.is_store order by o.created_at limit 1));
delete from public.loyalty_cards where outlet_id is null;

alter table public.loyalty_cards
  alter column outlet_id set not null,
  drop constraint loyalty_cards_org_id_customer_id_key,
  drop constraint loyalty_cards_org_id_phone_key,
  add constraint loyalty_cards_outlet_customer_key unique (outlet_id, customer_id),
  -- One phone number, one cardholder per card (it isn't verified yet, CLAUDE.md §7).
  add constraint loyalty_cards_outlet_phone_key unique (outlet_id, phone),
  add foreign key (outlet_id, org_id) references public.outlets (id, org_id);
create index loyalty_cards_outlet_id_idx on public.loyalty_cards (outlet_id);

-- How many stamps earn the reward at an outlet; no row = the business's number.
create table public.loyalty_outlet_settings (
  outlet_id uuid primary key,
  org_id uuid not null references public.orgs (id) on delete cascade,
  stamps_needed smallint not null check (stamps_needed between 3 and 20),
  updated_at timestamptz not null default now(),
  foreign key (outlet_id, org_id) references public.outlets (id, org_id) on delete cascade
);
create index loyalty_outlet_settings_org_id_idx on public.loyalty_outlet_settings (org_id);
create index loyalty_outlet_settings_updated_at_idx on public.loyalty_outlet_settings (updated_at);

revoke all on public.loyalty_outlet_settings from anon;
revoke insert, update, delete on public.loyalty_outlet_settings from authenticated;
alter table public.loyalty_outlet_settings enable row level security;
create policy "members read outlet loyalty settings" on public.loyalty_outlet_settings
  for select to authenticated using (private.is_org_member(org_id));

-- The stamps for the reward at an outlet: its own number, else the program's last tier.
create function private.loyalty_stamps_needed(p_outlet uuid)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select stamps_needed from public.loyalty_outlet_settings where outlet_id = p_outlet),
    (select (pr.rules -> 'tiers' -> -1 ->> 'at')::int
     from public.outlets o join public.loyalty_programs pr on pr.org_id = o.org_id
     where o.id = p_outlet));
$$;
revoke all on function private.loyalty_stamps_needed from public, anon, authenticated;

-- Owners, and managers at their outlets, set the outlet's number; null goes back to the business's.
create function public.loyalty_set_outlet_stamps(p_outlet uuid, p_stamps int default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_outlet public.outlets := private.runs_outlet(p_outlet);
begin
  if p_stamps is null then
    delete from public.loyalty_outlet_settings where outlet_id = v_outlet.id;
    return;
  end if;
  if p_stamps not between 3 and 20 then
    raise exception 'Use 3 to 20 stamps.' using errcode = '22023';
  end if;
  insert into public.loyalty_outlet_settings (outlet_id, org_id, stamps_needed)
  values (v_outlet.id, v_outlet.org_id, p_stamps)
  on conflict (outlet_id) do update set stamps_needed = excluded.stamps_needed, updated_at = now();
end;
$$;
grant execute on function public.loyalty_set_outlet_stamps to authenticated;

-- ---------------------------------------------------------------------------------------------
-- No gap, no daily cap; a bill within 5 minutes
-- ---------------------------------------------------------------------------------------------

alter table public.loyalty_programs alter column bill_match_minutes set default 5;
update public.loyalty_programs set
  bill_match_minutes = 5,
  rules = rules || jsonb_build_object('limits',
    (coalesce(rules -> 'limits', '{}'::jsonb) - 'maxPerDay') || '{"cooldownMinutes": 0}'::jsonb);

-- ---------------------------------------------------------------------------------------------
-- The card page: one card per outlet
-- ---------------------------------------------------------------------------------------------

create or replace function public.loyalty_card(p_slug text)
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
begin
  select * into v_org from public.orgs where slug = p_slug;
  if v_org.id is null then
    return null;
  end if;
  select * into v_program from public.loyalty_programs where org_id = v_org.id and is_active;
  select * into v_me from public.loyalty_customers where id = (select auth.uid());
  return jsonb_build_object(
    'merchant', jsonb_build_object('name', v_org.name, 'slug', v_org.slug,
      'outlets', coalesce((
        select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'city', o.city,
                         'stampsNeeded', st.stamps_needed) order by o.name)
        from public.outlets o
        left join public.loyalty_outlet_settings st on st.outlet_id = o.id
        where o.org_id = v_org.id and o.is_active and not o.is_store), '[]'::jsonb)),
    'program', case when v_program.org_id is null then null else v_program.rules end,
    'me', case when v_me.id is null then null else jsonb_build_object('name', v_me.name, 'phone', v_me.phone) end,
    'cards', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'outletId', c.outlet_id, 'stamps', c.stamps, 'points', c.points,
        'lifetimeStamps', c.lifetime_stamps, 'lastStampAt', c.last_stamp_at)
        order by c.last_stamp_at desc nulls last, c.created_at desc)
      from public.loyalty_cards c
      where c.org_id = v_org.id and c.customer_id = v_me.id), '[]'::jsonb),
    'rewards', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'code', r.code,
                                          'expiresAt', r.expires_at, 'unlockedAt', r.unlocked_at,
                                          'outletId', c.outlet_id)
                       order by r.unlocked_at)
      from public.loyalty_rewards r
      join public.loyalty_cards c on c.id = r.card_id
      where c.org_id = v_org.id and c.customer_id = v_me.id and r.status = 'available'
        and (r.expires_at is null or r.expires_at > now())
    ), '[]'::jsonb),
    'pending', (
      select jsonb_build_object('id', s.id, 'createdAt', s.created_at, 'outletId', s.outlet_id)
      from public.loyalty_stamps s
      where s.org_id = v_org.id and s.customer_id = v_me.id and s.status = 'pending'
        and s.created_at > now() - interval '12 hours'
      order by s.created_at desc limit 1
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Claiming: the card at the tapped outlet
-- ---------------------------------------------------------------------------------------------

create or replace function public.loyalty_begin_claim(p jsonb)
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

  select * into v_card from public.loyalty_cards
  where outlet_id = v_intent.outlet_id and customer_id = v_me.id;
  if v_card.id is null then
    if exists (select 1 from public.loyalty_cards where outlet_id = v_intent.outlet_id and phone = v_me.phone) then
      return jsonb_build_object('error', 'phone_taken');
    end if;
    insert into public.loyalty_cards (org_id, outlet_id, customer_id, phone)
    values (v_intent.org_id, v_intent.outlet_id, v_me.id, v_me.phone)
    returning * into v_card;
  end if;

  -- One open request per card: a second tap while waiting joins the first.
  select * into v_stamp from public.loyalty_stamps
  where card_id = v_card.id and status = 'pending' and created_at > now() - interval '12 hours';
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

create or replace function private.loyalty_context(p_stamp uuid)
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
    'billMatchMinutes', coalesce(pr.bill_match_minutes, 5),
    'stampsNeeded', (select stamps_needed from public.loyalty_outlet_settings where outlet_id = s.outlet_id),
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
        and o.created_at > now() - make_interval(mins => coalesce(pr.bill_match_minutes, 5))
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

-- ---------------------------------------------------------------------------------------------
-- "Is this your number?": the newest bill at the tapped outlet with a number and no card yet
-- ---------------------------------------------------------------------------------------------

create function private.loyalty_suggested_bill(p_intent public.loyalty_intents)
returns table (order_id uuid, phone text, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.customer_phone,
         coalesce(o.customer_name,
                  (select cu.name from public.customers cu where cu.org_id = o.org_id and cu.phone = o.customer_phone))
  from public.orders o
  left join public.loyalty_programs pr on pr.org_id = o.org_id
  where o.outlet_id = p_intent.outlet_id and o.status = 'paid' and o.customer_phone is not null
    and o.created_at > now() - make_interval(mins => coalesce(pr.bill_match_minutes, 5))
    and not exists (select 1 from public.loyalty_stamps x where x.pos_order_id = o.id)
    and not exists (select 1 from public.loyalty_cards k
                    where k.outlet_id = o.outlet_id and k.phone = o.customer_phone)
  order by o.created_at desc
  limit 1;
$$;
revoke all on function private.loyalty_suggested_bill from public, anon, authenticated;

-- p: { intentId } → { hint: '98•••••210', name: 'Asha' | null } or { none: true }
create function public.loyalty_suggest(p jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_intent public.loyalty_intents;
  v_bill record;
begin
  select * into v_intent from public.loyalty_intents where id = (p ->> 'intentId')::uuid;
  if v_intent.id is null or v_intent.claimed_by is not null or v_intent.expires_at < now() then
    return jsonb_build_object('none', true);
  end if;
  select * into v_bill from private.loyalty_suggested_bill(v_intent);
  if v_bill.order_id is null then
    return jsonb_build_object('none', true);
  end if;
  return jsonb_build_object(
    'hint', left(v_bill.phone, 2) || '•••••' || right(v_bill.phone, 3),
    -- First name only: whoever is holding the phone needn't learn more.
    'name', nullif(split_part(trim(coalesce(v_bill.name, '')), ' ', 1), ''));
end;
$$;

-- "Yes, that's me": the profile comes from that bill. The hint must still match what was shown
-- (another bill may have come in meanwhile). p: { intentId, customerId, hint, name? }
create function public.loyalty_take_suggestion(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_intent public.loyalty_intents;
  v_bill record;
  v_name text;
begin
  if exists (select 1 from public.loyalty_customers where id = (p ->> 'customerId')::uuid) then
    return jsonb_build_object('error', 'has_profile');
  end if;
  select * into v_intent from public.loyalty_intents where id = (p ->> 'intentId')::uuid for update;
  if v_intent.id is null or v_intent.claimed_by is not null or v_intent.expires_at < now() then
    return jsonb_build_object('error', 'expired');
  end if;
  select * into v_bill from private.loyalty_suggested_bill(v_intent);
  if v_bill.order_id is null
     or left(v_bill.phone, 2) || '•••••' || right(v_bill.phone, 3) <> coalesce(p ->> 'hint', '') then
    return jsonb_build_object('error', 'changed');
  end if;
  v_name := coalesce(nullif(trim(coalesce(v_bill.name, '')), ''), nullif(trim(coalesce(p ->> 'name', '')), ''));
  if v_name is null then
    return jsonb_build_object('error', 'needs_name');
  end if;
  insert into public.loyalty_customers (id, name, phone)
  values ((p ->> 'customerId')::uuid, left(v_name, 80), v_bill.phone);
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.loyalty_suggest, public.loyalty_take_suggestion from public, anon, authenticated;
grant execute on function public.loyalty_suggest, public.loyalty_take_suggestion to service_role;

-- ---------------------------------------------------------------------------------------------
-- The counter's paid screen: "Tap the stamp on their phone", then who was stamped
-- ---------------------------------------------------------------------------------------------

-- null when this outlet has no card or no working stamp; otherwise { needed, stamp: null | {…} }.
create function public.loyalty_order_stamp(p_order uuid, p_outlet uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  if not private.can_access_outlet(p_outlet) then
    raise exception 'You don''t work at that outlet.' using errcode = '42501';
  end if;
  select o.org_id into v_org from public.outlets o
  join public.loyalty_programs pr on pr.org_id = o.org_id and pr.is_active and pr.stamp_mode = 'bill_match'
  where o.id = p_outlet;
  if v_org is null or not exists (select 1 from public.loyalty_stamp_points
                                  where outlet_id = p_outlet and is_active) then
    return null;
  end if;
  return jsonb_build_object(
    'needed', private.loyalty_stamps_needed(p_outlet),
    'stamp', (
      select jsonb_build_object('name', cu.name, 'stamps', c.stamps,
        'reward', (select r.title from public.loyalty_rewards r
                   where r.card_id = c.id and r.unlocked_at >= s.decided_at - interval '5 seconds'
                   order by r.unlocked_at desc limit 1))
      from public.loyalty_stamps s
      join public.loyalty_cards c on c.id = s.card_id
      join public.loyalty_customers cu on cu.id = s.customer_id
      where s.pos_order_id = p_order and s.outlet_id = p_outlet and s.status = 'approved'));
end;
$$;
grant execute on function public.loyalty_order_stamp to authenticated;

-- ---------------------------------------------------------------------------------------------
-- A reward is used at the outlet whose card earned it
-- ---------------------------------------------------------------------------------------------

create or replace function public.loyalty_redeem(p_org uuid, p_outlet uuid, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reward public.loyalty_rewards;
  v_card_outlet uuid;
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
  select outlet_id into v_card_outlet from public.loyalty_cards where id = v_reward.card_id;
  if v_card_outlet <> p_outlet then
    raise exception 'This reward is from the card at %. Use it there.',
      (select name from public.outlets where id = v_card_outlet) using errcode = '22023';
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
