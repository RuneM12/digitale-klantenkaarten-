-- Test: Wallet-kaart, webmeldingen en berichten van de zaak.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(19);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000004a1', 'eigenaar-a4@test.local'),
  ('00000000-0000-0000-0000-0000000004b1', 'eigenaar-b4@test.local'),
  ('00000000-0000-0000-0000-0000000004c1', null),
  ('00000000-0000-0000-0000-0000000004c2', null);
insert into public.merchants (id, slug, name, stamp_goal) values
  ('40000000-0000-0000-0000-00000000000a', 'test4-bakker', 'Testbakker 4', 10),
  ('40000000-0000-0000-0000-00000000000b', 'test4-slager', 'Testslager 4', 10);
insert into public.merchant_members (merchant_id, user_id) values
  ('40000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000004a1'),
  ('40000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000004b1');
insert into public.customers (id, merchant_id, first_name, stamp_balance, auth_user_id) values
  ('41000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-00000000000a', 'Anna', 3, '00000000-0000-0000-0000-0000000004c1'),
  ('41000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-00000000000a', 'Bram', 1, '00000000-0000-0000-0000-0000000004c2');

create or replace function pg_temp.login_als(p_user uuid)
returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

-- ---------------------------------------------------------------------
-- Klantenpagina
-- ---------------------------------------------------------------------
select pg_temp.login_als('00000000-0000-0000-0000-0000000004c1');
select is(public.customer_wallet_info('test4-bakker') ->> 'customer_id', '41000000-0000-0000-0000-000000000001',
  'klant krijgt enkel zijn eigen kaart-id');
select throws_ok($$select public.customer_wallet_info('test4-slager')$$, 'P0002', null,
  'geen kaart bij een zaak waar hij niet geregistreerd is');
select lives_ok($$select public.customer_push_subscribe('test4-bakker', 'https://push.example.test/abc',
  'BPa1234567890123456789012345678901234567890', 'auth12345678')$$, 'meldingen aanzetten');
select throws_ok($$select public.customer_push_subscribe('test4-bakker', 'http://onveilig.test/x',
  'BPa1234567890123456789012345678901234567890', 'auth12345678')$$, '22023', null, 'enkel https-adressen');
select throws_ok($$select * from public.customer_notify_state$$, '42501', null,
  'de browser kan de meldingsstand niet lezen');
set local role postgres;
select is((select last_balance from public.customer_notify_state where customer_id = '41000000-0000-0000-0000-000000000001'), 3,
  'bij het aanzetten wordt de huidige stand onthouden');
select pg_temp.login_als('00000000-0000-0000-0000-0000000004c1');
select throws_ok($$select * from public.push_subscriptions$$, '42501', null,
  'de browser kan de meldingsgegevens niet lezen');
select throws_ok($$select * from public.wallet_passes$$, '42501', null,
  'de browser kan de Wallet-kaarten niet lezen');
select throws_ok($$select * from public.push_vapid$$, '42501', null,
  'de browser kan de meldingssleutel niet lezen');

-- Een andere klant kan het abonnement van Anna niet verwijderen
select pg_temp.login_als('00000000-0000-0000-0000-0000000004c2');
select lives_ok($$select public.customer_push_unsubscribe('https://push.example.test/abc')$$,
  'uitschrijven van andermans gsm geeft geen fout');
set local role postgres;
select is((select count(*)::int from public.push_subscriptions), 1, '... maar verwijdert ook niets');

select pg_temp.login_als('00000000-0000-0000-0000-0000000004c1');
select lives_ok($$select public.customer_push_unsubscribe('https://push.example.test/abc')$$, 'eigen gsm uitschrijven');
set local role postgres;
select is((select count(*)::int from public.push_subscriptions), 0, 'abonnement is weg');

-- ---------------------------------------------------------------------
-- Berichten van de zaak
-- ---------------------------------------------------------------------
select pg_temp.login_als('00000000-0000-0000-0000-0000000004a1');
select is(public.message_reach('40000000-0000-0000-0000-00000000000a') ->> 'sent_today', 'false',
  'nog geen bericht vandaag');
select isnt(public.create_merchant_message('40000000-0000-0000-0000-00000000000a', 'Kerstbrood', 'Vanaf morgen in de winkel!'),
  null, 'bericht klaarzetten');
select throws_ok($$select public.create_merchant_message('40000000-0000-0000-0000-00000000000a', 'Nog eentje', 'Tweede bericht')$$,
  'P0001', null, 'max. 1 bericht per dag');
select throws_ok($$select public.create_merchant_message('40000000-0000-0000-0000-00000000000b', 'Indringer', 'Spam')$$,
  '42501', null, 'geen berichten namens een andere zaak');
select throws_ok($$select public.message_reach('40000000-0000-0000-0000-00000000000b')$$,
  '42501', null, 'geen bereik van een andere zaak');

-- ---------------------------------------------------------------------
-- Trigger: stempelen blijft werken, ook zonder pg_net of instellingen
-- ---------------------------------------------------------------------
set local role postgres;
insert into public.wallet_passes (customer_id, merchant_id, platform, object_id)
values ('41000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-00000000000a', 'google', 'x.c-1');
insert into private.app_config values ('functions_url', 'https://voorbeeld.test/functions/v1'), ('anon_key', 'test');
select pg_temp.login_als('00000000-0000-0000-0000-0000000004a1');
select is((public.award_stamps('41000000-0000-0000-0000-000000000001', 1) ->> 'stamp_balance')::int, 4,
  'stempel geven werkt ook voor een klant met een Wallet-kaart');

select * from finish();
rollback;
