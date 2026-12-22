-- Test: de quote van de dag is een optie per zaak, standaard uit.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(8);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000009ad', 'beheer9@test.local');
insert into public.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000009ad');
insert into public.merchants (id, slug, name) values
  ('90000000-0000-0000-0000-00000000000a', 'quote-aan', 'Quote aan'),
  ('90000000-0000-0000-0000-00000000000b', 'quote-uit', 'Quote uit');
insert into public.customers (id, merchant_id, first_name) values
  ('90000000-0000-0000-0000-0000000000c1', '90000000-0000-0000-0000-00000000000a', 'Sofie'),
  ('90000000-0000-0000-0000-0000000000c2', '90000000-0000-0000-0000-00000000000b', 'Jonas');
insert into public.wallet_passes (customer_id, merchant_id, platform, object_id) values
  ('90000000-0000-0000-0000-0000000000c1', '90000000-0000-0000-0000-00000000000a', 'google', 'k1'),
  ('90000000-0000-0000-0000-0000000000c2', '90000000-0000-0000-0000-00000000000b', 'google', 'k2');
delete from private.app_config;
insert into private.app_config (key, value) values ('functions_url', 'http://127.0.0.1:1'), ('anon_key', 'test');

select is(private.queue_daily_quotes(), 0, 'standaard uit: geen enkele zaak ingepland');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000009ad","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(public.admin_set_branding('90000000-0000-0000-0000-00000000000a', '{"daily_quote":true}') -> 'daily_quote',
  'true'::jsonb, 'aanzetten wordt bewaard');
select ok(not (public.admin_set_branding('90000000-0000-0000-0000-00000000000b', '{"daily_quote":"ja"}') ? 'daily_quote'),
  'enkel true zet de optie aan');
select throws_ok('select private.queue_daily_quotes()', '42501', null, 'een gebruiker kan de ronde niet zelf starten');
reset role;

select is(private.queue_daily_quotes(), 1, 'enkel de zaak met de optie aan wordt ingepland');

update public.wallet_passes set quote_date = current_date where customer_id = '90000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select ok(not (public.admin_set_branding('90000000-0000-0000-0000-00000000000a', '{"daily_quote":false}') ? 'daily_quote'),
  'uitzetten wordt bewaard');
reset role;
select is(private.queue_daily_quotes(), 1, 'na uitzetten nog ingepland zolang er een quote op een kaart staat');
update public.wallet_passes set quote_date = null where customer_id = '90000000-0000-0000-0000-0000000000c1';
select is(private.queue_daily_quotes(), 0, 'daarna niet meer');

select * from finish();
rollback;
