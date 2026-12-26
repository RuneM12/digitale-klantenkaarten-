-- Test: de zaak krijgt één melding per nieuwe aanvraag, en enkel voor de eigen zaak.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(24);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000012a1', 'eigenaar-a@test.be'),
  ('00000000-0000-0000-0000-0000000012b1', 'eigenaar-b@test.be');
insert into public.merchants (id, slug, name, stamp_goal, welcome_stamps) values
  ('12000000-0000-0000-0000-00000000000a', 'melding-bakker', 'Meldingbakker', 10, 0),
  ('12000000-0000-0000-0000-00000000000b', 'melding-slager', 'Meldingslager', 10, 0);
insert into public.merchant_members (merchant_id, user_id) values
  ('12000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000012a1'),
  ('12000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000012b1');
insert into public.customers (id, merchant_id, first_name) values
  ('12000000-0000-0000-0000-0000000000c1', '12000000-0000-0000-0000-00000000000a', 'Sofie');

create or replace function pg_temp.login_als(p_user uuid)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

-- De optie staat standaard uit, en enkel de platformbeheerder zet ze aan
select is((select count(*)::int from public.merchants where request_push), 0, 'standaard uit voor elke zaak');
select pg_temp.login_als('00000000-0000-0000-0000-0000000012a1');
select throws_ok($$select public.merchant_push_subscribe('12000000-0000-0000-0000-00000000000a',
  'https://push.test/a', 'sleutel-van-minstens-20-tekens', 'geheim-123')$$, '42501',
  'Meldingen staan niet aan voor deze zaak', 'geen meldingen zolang de optie uit staat');
select throws_ok($$select public.admin_set_request_push('12000000-0000-0000-0000-00000000000a', true)$$, '42501', null,
  'eigenaar zet de optie niet zelf aan');
select throws_ok($$update public.merchants set request_push = true$$, '42501', null, 'ook niet rechtstreeks in de tabel');
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000012f1', 'beheer@test.be');
insert into public.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000012f1');
select pg_temp.login_als('00000000-0000-0000-0000-0000000012f1');
select throws_ok($$select public.admin_set_request_push('12000000-0000-0000-0000-00000000000a', true)$$, '42501', null,
  'beheerder zonder tweestapsverificatie wordt geweigerd');
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000012f1","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$select public.admin_set_request_push('12000000-0000-0000-0000-00000000000a', true)$$, 'beheerder zet de optie aan');
reset role;

-- Eigenaar A zet meldingen aan
select pg_temp.login_als('00000000-0000-0000-0000-0000000012a1');
select lives_ok($$select public.merchant_push_subscribe('12000000-0000-0000-0000-00000000000a',
  'https://push.test/a', 'sleutel-van-minstens-20-tekens', 'geheim-123')$$, 'eigenaar zet meldingen aan');
select lives_ok($$select public.merchant_push_subscribe('12000000-0000-0000-0000-00000000000a',
  'https://push.test/a', 'sleutel-van-minstens-20-tekens', 'geheim-456')$$, 'opnieuw aanzetten mag');
select ok(public.merchant_push_status('12000000-0000-0000-0000-00000000000a', 'https://push.test/a'), 'status staat aan');
select throws_ok($$select public.merchant_push_subscribe('12000000-0000-0000-0000-00000000000b',
  'https://push.test/a', 'sleutel-van-minstens-20-tekens', 'geheim-123')$$, '42501', null,
  'geen meldingen van een andere zaak');
select throws_ok($$select public.merchant_push_subscribe('12000000-0000-0000-0000-00000000000a',
  'http://onveilig.test', 'sleutel-van-minstens-20-tekens', 'geheim-123')$$, '22023', null, 'enkel een veilig adres');
select throws_ok('select * from public.merchant_push_subscriptions', '42501', null, 'toestelgegevens niet leesbaar in de browser');
select throws_ok($$select public.claim_request_push(gen_random_uuid())$$, '42501', null, 'claimen enkel door de serverfunctie');
reset role;
select is((select count(*)::int from public.merchant_push_subscriptions), 1, 'geen dubbel toestel');

-- Eigenaar B kan de melding van A niet uitzetten
select pg_temp.login_als('00000000-0000-0000-0000-0000000012b1');
select public.merchant_push_unsubscribe('https://push.test/a');
reset role;
select is((select count(*)::int from public.merchant_push_subscriptions), 1, 'een ander kan mijn melding niet uitzetten');

-- Nieuwe aanvraag
select lives_ok($$insert into public.scan_requests (id, merchant_id, customer_id) values
  ('12000000-0000-0000-0000-0000000000d1', '12000000-0000-0000-0000-00000000000a', '12000000-0000-0000-0000-0000000000c1')$$,
  'aanvraag lukt met meldingen aan');
create temp table claim as select public.claim_request_push('12000000-0000-0000-0000-0000000000d1') as c;
select is((select c ->> 'first_name' from claim), 'Sofie', 'melding bevat de voornaam');
select is((select jsonb_array_length(c -> 'subscriptions') from claim), 1, 'melding gaat naar het toestel van de zaak');
select is(public.claim_request_push('12000000-0000-0000-0000-0000000000d1'), null, 'dezelfde aanvraag meldt geen tweede keer');

insert into public.scan_requests (id, merchant_id, customer_id, created_at) values
  ('12000000-0000-0000-0000-0000000000d2', '12000000-0000-0000-0000-00000000000a', '12000000-0000-0000-0000-0000000000c1',
   now() - interval '11 minutes');
select is(public.claim_request_push('12000000-0000-0000-0000-0000000000d2'), null, 'verlopen aanvraag geeft geen melding');

-- Optie weer uit: geen melding, ook niet voor toestellen die ze al aangezet hadden
update public.merchants set request_push = false where id = '12000000-0000-0000-0000-00000000000a';
insert into public.scan_requests (id, merchant_id, customer_id) values
  ('12000000-0000-0000-0000-0000000000d4', '12000000-0000-0000-0000-00000000000a', '12000000-0000-0000-0000-0000000000c1');
select is(public.claim_request_push('12000000-0000-0000-0000-0000000000d4'), null, 'optie uit = geen melding');
update public.merchants set request_push = true where id = '12000000-0000-0000-0000-00000000000a';

-- Geen toegang meer tot de zaak = geen melding meer
delete from public.merchant_members where user_id = '00000000-0000-0000-0000-0000000012a1';
insert into public.scan_requests (id, merchant_id, customer_id) values
  ('12000000-0000-0000-0000-0000000000d3', '12000000-0000-0000-0000-00000000000a', '12000000-0000-0000-0000-0000000000c1');
select is(jsonb_array_length(public.claim_request_push('12000000-0000-0000-0000-0000000000d3') -> 'subscriptions'), 0,
  'wie geen toegang meer heeft, krijgt geen melding');

-- Uitzetten
select pg_temp.login_als('00000000-0000-0000-0000-0000000012a1');
select public.merchant_push_unsubscribe('https://push.test/a');
select ok(not public.merchant_push_status('12000000-0000-0000-0000-00000000000a', 'https://push.test/a'), 'status staat uit');
reset role;
select is((select count(*)::int from public.merchant_push_subscriptions), 0, 'uitzetten verwijdert het toestel');

select * from finish();
rollback;
