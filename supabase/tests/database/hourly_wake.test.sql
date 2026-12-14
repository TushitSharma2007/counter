-- The hourly wake-up runs in the database; only the secret key sets where it calls, and with
-- nothing set (a local stack) it calls nothing.
begin;
select plan(4);

select is((select schedule from cron.job where jobname = 'counter-hourly'), '7 * * * *', 'runs at 7 past every hour');
select lives_ok($$select private.wake_jobs()$$, 'with no target it does nothing');
select is((select count(*)::int from net.http_request_queue), 0, 'and queues no call');

set local role authenticated;
select throws_ok($$select public.set_wake_target('https://example.com', 'k')$$, '42501', null,
  'a signed-in user cannot point it somewhere');
reset role;

select * from finish();
rollback;
