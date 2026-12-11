-- Daily summary: only owners set it up; Telegram chats come only through a one-time link the bot
-- spends; at most 5 of each kind; nobody reads another café's; the numbers add up; a locked
-- subscription locks it.
begin;
select plan(21);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner-a@test.local'),
  ('a0000000-0000-0000-0000-0000000000a2', 'manager-a@test.local'),
  ('b0000000-0000-0000-0000-00000000000b', 'owner-b@test.local');
insert into public.profiles (id, full_name) values
  ('a0000000-0000-0000-0000-00000000000a', 'Owner A'),
  ('a0000000-0000-0000-0000-0000000000a2', 'Manager A'),
  ('b0000000-0000-0000-0000-00000000000b', 'Owner B');
insert into public.orgs (id, name, slug) values
  ('a1000000-0000-0000-0000-000000000000', 'Org A', 'org-a'),
  ('b1000000-0000-0000-0000-000000000000', 'Org B', 'org-b');
insert into public.outlets (id, org_id, name, code) values
  ('a1000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000000', 'A One', 'AONE');
insert into public.memberships (id, org_id, user_id, role, outlet_ids) values
  ('a2000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner', '{}'),
  ('a2000000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-0000000000a2', 'manager', '{a1000000-0000-0000-0000-0000000000a1}'),
  ('b2000000-0000-0000-0000-00000000000b', 'b1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-00000000000b', 'owner', '{}');
insert into public.devices (id, org_id, outlet_id, code, label, kind, secret_hash) values
  ('d0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-0000000000a1',
   'T1', 'Counter', 'counter', encode(extensions.digest('secret-one', 'sha256'), 'hex'));

-- A day's bill at Org A: ₹149, ₹100 cash and ₹49 UPI.
set local role anon;
select public.upsert_order(jsonb_build_object(
    'id', '5b000000-0000-7000-8000-0000000000b1', 'deviceId', 'd0000000-0000-0000-0000-000000000001',
    'outletId', 'a1000000-0000-0000-0000-0000000000a1', 'financialYear', '2627', 'billSeq', 1,
    'billNumber', 'AONE-T1/2627/000001', 'businessDate', '2026-12-07', 'createdAt', '2026-12-07T07:00:00Z',
    'orderType', 'counter',
    'billedBy', jsonb_build_object('membershipId', 'a2000000-0000-0000-0000-0000000000a2', 'name', 'Manager A'),
    'tax', jsonb_build_object('gstScheme', 'regular', 'pricesIncludeTax', true, 'rounding', 'bill'),
    'totals', jsonb_build_object('itemTotalPaise', 14900, 'taxablePaise', 14190, 'cgstPaise', 355,
                                 'sgstPaise', 355, 'roundOffPaise', 0, 'totalPaise', 14900),
    'lines', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'itemId', null, 'name', 'Cold Coffee',
      'variantName', null, 'modifiers', '[]'::jsonb, 'unitPaise', 14900, 'qty', 1, 'taxRateBp', 500, 'lineTotalPaise', 14900)),
    'payments', jsonb_build_array(
      jsonb_build_object('id', gen_random_uuid(), 'mode', 'cash', 'amountPaise', 10000, 'tenderedPaise', null),
      jsonb_build_object('id', gen_random_uuid(), 'mode', 'upi', 'amountPaise', 4900, 'tenderedPaise', null))),
  'secret-one');
reset role;

-- Owner A ---------------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
create temp table link as select public.create_telegram_link('a1000000-0000-0000-0000-000000000000') as code;
grant select on link to service_role;
select ok((select code ~ '^[0-9a-f]{24}$' from link), 'the owner gets a one-time Telegram code');
select lives_ok($$insert into public.summary_recipients (org_id, channel, address)
  values ('a1000000-0000-0000-0000-000000000000', 'email', ' Owner.A@Example.com ')$$, 'the owner adds an email');
select is((select address from public.summary_recipients where channel = 'email'), 'owner.a@example.com',
  'kept lower-case and trimmed');
select throws_ok($$insert into public.summary_recipients (org_id, channel, address)
  values ('a1000000-0000-0000-0000-000000000000', 'telegram', '12345')$$, '42501', null,
  'a Telegram chat can''t be typed in; only the bot adds it');
select throws_ok($$insert into public.summary_recipients (org_id, channel, address)
  values ('a1000000-0000-0000-0000-000000000000', 'email', 'not an email')$$, '23514', null,
  'an address that isn''t an email is refused');
insert into public.summary_recipients (org_id, channel, address)
  select 'a1000000-0000-0000-0000-000000000000', 'email', 'x' || n || '@example.com' from generate_series(1, 4) n;
select throws_ok($$insert into public.summary_recipients (org_id, channel, address)
  values ('a1000000-0000-0000-0000-000000000000', 'email', 'sixth@example.com')$$, '23514', null,
  'at most 5 email addresses');
select lives_ok($$insert into public.summary_settings (org_id, send_hour) values ('a1000000-0000-0000-0000-000000000000', 9)$$,
  'the owner picks the hour');
select throws_ok($$insert into public.summary_sends (org_id, business_date, channel, status)
  values ('a1000000-0000-0000-0000-000000000000', '2026-12-07', 'email', 'sent')$$, '42501', null,
  'nobody but the sender writes what was sent');

select is((select (s ->> 'salesPaise')::bigint + (s ->> 'bills')::bigint
           from public.daily_summary('a1000000-0000-0000-0000-000000000000', '2026-12-07') s), 14901::bigint,
  'the summary has the day''s sales and bills');
select is((select s -> 'payments' from public.daily_summary('a1000000-0000-0000-0000-000000000000', '2026-12-07') s),
  '{"cash": 10000, "upi": 4900, "card": 0, "due": 0, "advance": 0, "online": 0}'::jsonb, 'and the payment mix');
select is((select s -> 'topItems' -> 0 ->> 'name' from public.daily_summary('a1000000-0000-0000-0000-000000000000', '2026-12-07') s),
  'Cold Coffee', 'and the top items');

-- The manager, and the other café ---------------------------------------------------------------
set local request.jwt.claims to '{"sub": "a0000000-0000-0000-0000-0000000000a2", "role": "authenticated"}';
select throws_ok($$select public.create_telegram_link('a1000000-0000-0000-0000-000000000000')$$, '42501', null,
  'a manager can''t connect Telegram');
select throws_ok($$select public.daily_summary('a1000000-0000-0000-0000-000000000000', '2026-12-07')$$, '42501', null,
  'or read the summary');
set local request.jwt.claims to '{"sub": "b0000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select count(*) from public.summary_recipients) + (select count(*) from public.summary_settings), 0::bigint,
  'another café''s owner sees none of it');
select throws_ok($$select public.daily_summary('a1000000-0000-0000-0000-000000000000', '2026-12-07')$$, '42501', null,
  'nor its numbers');

-- The bot spends the code once ------------------------------------------------------------------
reset role;
set local role service_role;
set local request.jwt.claims to '{"role": "service_role"}';
select is(public.claim_telegram_link((select code from link), '987654321', 'Ravi'), 'Org A',
  'the bot connects the chat and names the café');
select is(public.claim_telegram_link((select code from link), '111', 'Someone else'), null,
  'the same code never works twice');
select is((select send_hour::int || ' ' || locked::text from public.summary_due_orgs()
           where org_id = 'a1000000-0000-0000-0000-000000000000'), '9 false', 'the sender sees the café, its hour, unlocked');
reset role;
set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$select * from public.summary_due_orgs()$$, '42501', null, 'owners can''t list every café');
reset role;
select is((select label from public.summary_recipients where channel = 'telegram' and address = '987654321'),
  'Ravi', 'the chat is a recipient now');

-- A locked subscription locks it ----------------------------------------------------------------
insert into public.subscription_periods (org_id, starts_on, ends_on, amount_paise)
values ('a1000000-0000-0000-0000-000000000000', (now() at time zone 'Asia/Kolkata')::date - 60,
        (now() at time zone 'Asia/Kolkata')::date - 30, 99900);
set local role authenticated;
set local request.jwt.claims to '{"sub": "a0000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select throws_ok($$delete from public.summary_recipients where address = 'x1@example.com'$$, '42501', null,
  'locked: the owner can''t change recipients');

select * from finish();
rollback;
