-- Imprint: one customer, many browsers. On an iPhone a QR scan can open in a separate in-app
-- Safari window (Code Scanner, some camera apps) that doesn't share Safari's cookies and forgets
-- them when it closes, so every scan there looks like a new person; their number then clashes with
-- the card they already have and no stamp was given (13 Dec 2026, Coffee Century).
--
-- Now a sign-in the server hasn't seen joins the existing customer when a fresh bill proves it:
-- a paid bill at this outlet, in the bill-match window, not stamped yet, with the number of a card
-- there. "Is this your number?" offers that number too, and Yes (or typing it) links this sign-in
-- to that customer (loyalty_customers.same_as). The card page and claims then use the customer
-- it is linked to. Each link is logged (card.linked) for the owner's Activity view.

alter table public.loyalty_customers add column same_as uuid references public.loyalty_customers (id) on delete cascade;
create index loyalty_customers_same_as_idx on public.loyalty_customers (same_as) where same_as is not null;
create index loyalty_customers_created_at_idx on public.loyalty_customers (created_at);
comment on column public.loyalty_customers.same_as is
  'Another sign-in of this customer (a second browser): cards and claims use the customer named here.';

-- The customer a sign-in stands for.
create function private.loyalty_customer_of(p_user uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select same_as from public.loyalty_customers where id = p_user), p_user);
$$;
revoke all on function private.loyalty_customer_of from public, anon, authenticated;

-- A fresh bill at the intent's outlet with this number, not stamped yet: proof they are at the
-- counter with that number now.
create function private.loyalty_bill_proves(p_intent public.loyalty_intents, p_phone text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.orders o
    left join public.loyalty_programs pr on pr.org_id = o.org_id
    where o.outlet_id = p_intent.outlet_id and o.status = 'paid' and o.customer_phone = p_phone
      and o.created_at > now() - make_interval(mins => coalesce(pr.bill_match_minutes, 5))
      and not exists (select 1 from public.loyalty_stamps x where x.pos_order_id = o.id));
$$;
revoke all on function private.loyalty_bill_proves from public, anon, authenticated;

-- "Is this your number?" also offers a number that already has a card here (its holder's name).
create or replace function private.loyalty_suggested_bill(p_intent public.loyalty_intents)
returns table (order_id uuid, phone text, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.customer_phone,
         coalesce(o.customer_name,
                  (select lc.name from public.loyalty_cards k
                   join public.loyalty_customers lc on lc.id = k.customer_id
                   where k.outlet_id = o.outlet_id and k.phone = o.customer_phone),
                  (select cu.name from public.customers cu where cu.org_id = o.org_id and cu.phone = o.customer_phone))
  from public.orders o
  left join public.loyalty_programs pr on pr.org_id = o.org_id
  where o.outlet_id = p_intent.outlet_id and o.status = 'paid' and o.customer_phone is not null
    and o.created_at > now() - make_interval(mins => coalesce(pr.bill_match_minutes, 5))
    and not exists (select 1 from public.loyalty_stamps x where x.pos_order_id = o.id)
  order by o.created_at desc
  limit 1;
$$;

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

-- The card page shows the linked customer's cards.
select pg_temp.patch('public.loyalty_card(text)',
  $$select * into v_me from public.loyalty_customers where id = (select auth.uid());$$,
  $$select * into v_me from public.loyalty_customers where id = private.loyalty_customer_of((select auth.uid()));$$);

-- Claims act for the linked customer; a number that has a card here joins it when a bill proves it.
select pg_temp.patch('public.loyalty_begin_claim(jsonb)',
  $$select * into v_me from public.loyalty_customers where id = (p ->> 'customerId')::uuid;$$,
  $$select * into v_me from public.loyalty_customers where id = private.loyalty_customer_of((p ->> 'customerId')::uuid);$$);
select pg_temp.patch('public.loyalty_begin_claim(jsonb)',
  $$    if exists (select 1 from public.loyalty_cards where outlet_id = v_intent.outlet_id and phone = v_me.phone) then
      return jsonb_build_object('error', 'phone_taken');
    end if;
$$,
  $$    select * into v_card from public.loyalty_cards
    where outlet_id = v_intent.outlet_id and phone = v_me.phone;
    if v_card.id is not null then
      -- Their card, from another browser: join it if a fresh bill with this number proves it
      -- (and this sign-in has no cards of its own to lose).
      if exists (select 1 from public.loyalty_cards where customer_id = v_me.id)
         or not private.loyalty_bill_proves(v_intent, v_me.phone) then
        return jsonb_build_object('error', 'phone_taken');
      end if;
      update public.loyalty_customers set same_as = v_card.customer_id, updated_at = now()
      where id = v_me.id;
      insert into public.loyalty_events (org_id, type, payload)
      values (v_intent.org_id, 'card.linked', jsonb_build_object('cardId', v_card.id,
              'customerId', v_card.customer_id, 'signIn', v_me.id, 'intentId', v_intent.id));
      select * into v_me from public.loyalty_customers where id = v_card.customer_id;
      -- Still one stamp per customer per QR code, from however many browsers.
      if v_intent.qr_step is not null and exists (
           select 1 from public.loyalty_intents x
           where x.stamp_point_id = v_intent.stamp_point_id and x.qr_step = v_intent.qr_step
             and x.claimed_by = v_me.id) then
        return jsonb_build_object('error', 'already_used');
      end if;
    end if;
  end if;
  if v_card.id is null then
$$);

-- "Yes, that's me" with a number that has a card: the holder's name is already known.
select pg_temp.patch('public.loyalty_take_suggestion(jsonb)',
  $$  v_name := coalesce(nullif(trim(coalesce(v_bill.name, '')), ''), nullif(trim(coalesce(p ->> 'name', '')), ''));$$,
  $$  v_name := coalesce(nullif(trim(coalesce(v_bill.name, '')), ''), nullif(trim(coalesce(p ->> 'name', '')), ''),
                     (select lc.name from public.loyalty_cards k join public.loyalty_customers lc on lc.id = k.customer_id
                      where k.outlet_id = v_intent.outlet_id and k.phone = v_bill.phone));$$);
