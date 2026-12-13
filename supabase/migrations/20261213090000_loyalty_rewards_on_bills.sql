-- Free rewards on the bill (owner, 13 Dec 2026). A reward code taken at the counter puts the
-- reward's menu item on the bill at ₹0, linked to the reward. When the bill syncs, the line's
-- recipe comes out of stock like any sale, and the reward points at the bill. The owner sees
-- every reward earned and used, and reports and the daily summary count what was given.

alter table public.loyalty_rewards add column order_id uuid;
create index loyalty_rewards_order_id_idx on public.loyalty_rewards (order_id) where order_id is not null;
create index loyalty_rewards_unlocked_at_idx on public.loyalty_rewards (org_id, unlocked_at);

alter table public.order_items add column loyalty_reward_id uuid;
create index order_items_loyalty_reward_id_idx on public.order_items (loyalty_reward_id)
  where loyalty_reward_id is not null;

-- ---------------------------------------------------------------------------------------------
-- The counter: take a code (now with what to put on the bill), and give it back if the free
-- line comes off the bill before it is paid.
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
  return jsonb_build_object('id', v_reward.id, 'code', v_reward.code, 'title', v_reward.title,
    'reward', v_reward.reward,
    'customer', (select name from public.loyalty_customers where id = v_reward.customer_id));
end;
$$;

-- The free line came off a bill that wasn't paid: the reward is the customer's again.
create function public.loyalty_unredeem(p_reward uuid, p_outlet uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reward public.loyalty_rewards;
begin
  if not private.can_access_outlet(p_outlet) then
    raise exception 'You don''t work at that outlet.' using errcode = '42501';
  end if;
  select * into v_reward from public.loyalty_rewards where id = p_reward for update;
  if v_reward.id is null or v_reward.status <> 'redeemed' or v_reward.order_id is not null
     or v_reward.redeemed_outlet_id is distinct from p_outlet
     or v_reward.redeemed_at < now() - interval '1 day' then
    return;
  end if;
  update public.loyalty_rewards
  set status = 'available', redeemed_at = null, redeemed_by = null, redeemed_outlet_id = null
  where id = v_reward.id;
  insert into public.loyalty_events (org_id, type, payload)
  values (v_reward.org_id, 'reward.given_back', jsonb_build_object('rewardId', v_reward.id, 'outletId', p_outlet));
end;
$$;
grant execute on function public.loyalty_unredeem to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Saving a bill: the reward line keeps its reward, and the reward points at the bill.
-- ---------------------------------------------------------------------------------------------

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

do $do$
declare
  f regprocedure := 'public.upsert_order(jsonb, text)';
begin
  perform pg_temp.patch(f, 'tax_rate_bp, line_total_paise, sort, discount_paise, note',
    'tax_rate_bp, line_total_paise, sort, discount_paise, note, loyalty_reward_id');
  perform pg_temp.patch(f, $$nullif(trim(coalesce(v_line ->> 'note', '')), '')$$,
    $$nullif(trim(coalesce(v_line ->> 'note', '')), ''),
      case when (v_line ->> 'unitPaise')::bigint = 0 then (v_line ->> 'rewardId')::uuid end$$);
  -- Never at the cost of the bill: a reward that isn't this counter's to give is flagged.
  perform pg_temp.patch(f, 'update public.devices set last_seen_at = now() where id = v_device.id;',
    $$update public.loyalty_rewards r
  set order_id = (p ->> 'id')::uuid
  from public.order_items i
  where i.order_id = (p ->> 'id')::uuid and i.loyalty_reward_id = r.id
    and r.org_id = v_device.org_id and r.status = 'redeemed' and r.order_id is null;
  if exists (
    select 1 from public.order_items i
    where i.order_id = (p ->> 'id')::uuid and i.loyalty_reward_id is not null
      and not exists (select 1 from public.loyalty_rewards r
                      where r.id = i.loyalty_reward_id and r.order_id = (p ->> 'id')::uuid)
  ) then
    insert into public.audit_log (org_id, outlet_id, actor_membership_id, action, entity, entity_id, details)
    values (v_device.org_id, v_device.outlet_id, v_billed_by, 'order.reward_unmatched', 'order',
            (p ->> 'id')::uuid, jsonb_build_object('billNumber', p ->> 'billNumber'));
  end if;

  update public.devices set last_seen_at = now() where id = v_device.id;$$);

  -- Reports: every free reward given, with what its stock cost.
  f := 'public.report_extras(uuid, date, date, uuid)';
  perform pg_temp.patch(f, $$    'kotChanges', coalesce(($$,
    $$    'rewards', coalesce((
      select jsonb_agg(x.doc order by x.at desc)
      from (
        select p.created_at as at, jsonb_build_object(
          'at', p.created_at, 'outlet', o.name, 'billNumber', p.bill_number,
          'customer', coalesce(p.customer_name,
                               (select cu.name from public.customers cu
                                where cu.org_id = p.org_id and cu.phone = p.customer_phone),
                               p.customer_phone),
          'item', i.name || coalesce(' (' || i.variant_name || ')', ''), 'qty', i.qty,
          'costPaise', coalesce((select round(sum(-m.qty * m.unit_cost_paise))::bigint
                                 from public.stock_movements m where m.order_item_id = i.id), 0)
        ) as doc
        from public.order_items i
        join paid p on p.id = i.order_id
        join public.outlets o on o.id = p.outlet_id
        where i.loyalty_reward_id is not null
        order by p.created_at desc
        limit 500
      ) x
    ), '[]'::jsonb),
    'kotChanges', coalesce(($$);

  -- The daily summary: how many free rewards were given.
  f := 'public.daily_summary(uuid, date)';
  perform pg_temp.patch(f, $$      'lowStock', coalesce(($$,
    $$      'rewards', (
        select coalesce(sum(i.qty), 0) from public.order_items i join paid on paid.id = i.order_id
        where i.loyalty_reward_id is not null),
      'lowStock', coalesce(($$);
end;
$do$;

-- ---------------------------------------------------------------------------------------------
-- The owner's list: every reward earned in the dates, and what became of it.
-- ---------------------------------------------------------------------------------------------

create function public.loyalty_reward_log(p_org uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_org_role(p_org, '{owner,manager}') then
    raise exception 'Only owners and managers see rewards.' using errcode = '42501';
  end if;
  return (
    with r as (
      select r.*, c.outlet_id as card_outlet,
             case when r.status = 'available' and r.expires_at < now() then 'expired' else r.status end as state
      from public.loyalty_rewards r
      join public.loyalty_cards c on c.id = r.card_id
      where r.org_id = p_org
        and (r.unlocked_at at time zone 'Asia/Kolkata')::date between p_from and p_to
        and private.can_access_outlet(c.outlet_id)
    )
    select jsonb_build_object(
      'earned', (select count(*) from r),
      'used', (select count(*) from r where state = 'redeemed'),
      'waiting', (select count(*) from r where state = 'available'),
      'expired', (select count(*) from r where state = 'expired'),
      'rows', coalesce((
        select jsonb_agg(x.doc order by x.at desc)
        from (
          select r.unlocked_at as at, jsonb_build_object(
            'id', r.id, 'title', r.title, 'status', r.state,
            'customer', cu.name, 'phone', cu.phone,
            'outlet', (select name from public.outlets where id = r.card_outlet),
            'unlockedAt', r.unlocked_at, 'expiresAt', r.expires_at, 'redeemedAt', r.redeemed_at,
            'redeemedBy', (select pr.full_name from public.memberships m
                           join public.profiles pr on pr.id = m.user_id where m.id = r.redeemed_by),
            'billNumber', (select b.bill_number from public.orders b where b.id = r.order_id)
          ) as doc
          from r join public.loyalty_customers cu on cu.id = r.customer_id
          order by r.unlocked_at desc
          limit 300
        ) x
      ), '[]'::jsonb)
    )
  );
end;
$$;
grant execute on function public.loyalty_reward_log to authenticated;
