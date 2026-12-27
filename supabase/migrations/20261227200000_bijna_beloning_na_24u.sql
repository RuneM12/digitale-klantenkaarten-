-- =====================================================================
-- "Bijna aan uw beloning" pas 24 uur na de laatste stempel (zie 0017)
--
-- * customer_notify_state.near_due_at: wanneer de melding mag vertrekken (leeg =
--   niets gepland). De serverfunctie wallet-sync vult dit in en maakt het leeg.
-- * Elke 10 minuten roept de database wallet-sync aan voor wie aan de beurt is.
-- =====================================================================

alter table public.customer_notify_state add column near_due_at timestamptz;

create or replace function private.queue_near_rewards()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url   text;
  v_key   text;
  v_id    uuid;
  v_count integer := 0;
begin
  select value into v_url from private.app_config where key = 'functions_url';
  select value into v_key from private.app_config where key = 'anon_key';
  if v_url is null or v_key is null or to_regproc('net.http_post') is null then
    return 0;
  end if;
  -- Lukt het een dag lang niet, dan is de melding te oud om nog te versturen.
  for v_id in
    select customer_id from public.customer_notify_state
     where near_due_at <= now() and near_due_at > now() - interval '1 day'
  loop
    execute 'select net.http_post(url := $1, body := $2, headers := $3)'
      using v_url || '/wallet-sync',
            jsonb_build_object('customer_id', v_id),
            jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key, 'apikey', v_key);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function private.queue_near_rewards() from public, anon, authenticated;

do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('bijna-beloning', '*/10 * * * *', 'select private.queue_near_rewards()');
exception when others then
  raise notice 'pg_cron niet beschikbaar (lokaal): de melding "bijna aan uw beloning" wordt niet ingepland';
end;
$$;
