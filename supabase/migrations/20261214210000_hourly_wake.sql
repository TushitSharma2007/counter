-- The hourly wake-up (daily summaries, Google Sheets) runs in the database itself. GitHub's free
-- schedule ran the job only every 10 to 20 hours; pg_cron runs on time. The GitHub job stays as
-- a backup: both functions only do what is due, so an extra run changes nothing.
--
-- Where to call is a row set once on the live project (set_wake_target, secret key only). A
-- local stack has none, so it never calls anything.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create table private.wake_target (
  id boolean primary key default true check (id),
  url text not null check (url ~ '^https://'),
  -- The publishable key: public anyway (it is in the GitHub workflow).
  api_key text not null
);

create function private.wake_jobs()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_key text;
begin
  select url, api_key into v_url, v_key from private.wake_target;
  if v_url is null then
    return;
  end if;
  perform net.http_post(url := v_url || '/functions/v1/daily-summary', body := '{}'::jsonb,
    headers := jsonb_build_object('apikey', v_key, 'Content-Type', 'application/json'),
    timeout_milliseconds := 120000);
  perform net.http_post(url := v_url || '/functions/v1/sheets-sync', body := '{}'::jsonb,
    headers := jsonb_build_object('apikey', v_key, 'Content-Type', 'application/json'),
    timeout_milliseconds := 300000);
end;
$$;

-- Set once on the live project with the secret key (Counter HQ's key).
create function public.set_wake_target(p_url text, p_key text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.wake_target (url, api_key) values (rtrim(p_url, '/'), p_key)
  on conflict (id) do update set url = excluded.url, api_key = excluded.api_key;
$$;

revoke all on function private.wake_jobs, public.set_wake_target from public, anon, authenticated;
grant execute on function public.set_wake_target to service_role;

select cron.schedule('counter-hourly', '7 * * * *', $$select private.wake_jobs()$$);
