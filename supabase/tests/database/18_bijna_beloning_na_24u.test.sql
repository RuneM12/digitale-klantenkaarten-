-- Test: "bijna aan uw beloning" vertrekt pas als het geplande tijdstip voorbij is.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(5);

insert into public.merchants (id, slug, name) values ('17000000-0000-0000-0000-00000000000a', 'bijna-zaak', 'Bijna');
insert into public.customers (id, merchant_id, first_name) values
  ('17000000-0000-0000-0000-0000000000c1', '17000000-0000-0000-0000-00000000000a', 'Sofie');
delete from private.app_config;
insert into private.app_config (key, value) values ('functions_url', 'http://127.0.0.1:1'), ('anon_key', 'test');
delete from public.customer_notify_state;
insert into public.customer_notify_state (customer_id, last_balance, last_credits)
values ('17000000-0000-0000-0000-0000000000c1', 9, 0);

select is(private.queue_near_rewards(), 0, 'niets gepland: niets versturen');
update public.customer_notify_state set near_due_at = now() + interval '1 hour';
select is(private.queue_near_rewards(), 0, 'nog geen 24 uur voorbij: wachten');
update public.customer_notify_state set near_due_at = now() - interval '1 minute';
select is(private.queue_near_rewards(), 1, 'tijdstip voorbij: versturen');
update public.customer_notify_state set near_due_at = now() - interval '2 days';
select is(private.queue_near_rewards(), 0, 'te oud: niet meer versturen');

set local role authenticated;
select throws_ok('select private.queue_near_rewards()', '42501', null, 'een gebruiker kan de ronde niet zelf starten');
reset role;

select * from finish();
rollback;
