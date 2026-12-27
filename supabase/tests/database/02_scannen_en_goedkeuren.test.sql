-- Test: klant registreert, vraagt een stempel aan, de zaak keurt goed.
-- Regels van Rune The Baker: kaart van 10, welkomststempel 1, overschot loopt door.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(37);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'eigenaar-a@test.local'),
  ('00000000-0000-0000-0000-0000000000b1', 'eigenaar-b@test.local'),
  ('00000000-0000-0000-0000-0000000000c1', null),   -- gsm van klant 1 (anoniem)
  ('00000000-0000-0000-0000-0000000000c2', null);   -- gsm van klant 2 (anoniem)

insert into public.merchants (id, slug, name, stamp_goal, welcome_stamps) values
  ('10000000-0000-0000-0000-00000000000a', 'test-bakker', 'Testbakker', 10, 1),
  ('10000000-0000-0000-0000-00000000000b', 'test-slager', 'Testslager', 10, 0);
insert into public.merchant_members (merchant_id, user_id) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a1'),
  ('10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000b1');
insert into public.rewards (merchant_id, kind, threshold, title) values
  ('10000000-0000-0000-0000-00000000000a', 'stamps', 10, 'Gratis brood');

create or replace function pg_temp.login_als(p_user uuid, p_anon boolean default false)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', p_anon)::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

-- ---------------------------------------------------------------------
-- Klantenpagina zonder sessie
-- ---------------------------------------------------------------------
set local role anon;
select is(public.public_merchant('test-bakker') ->> 'name', 'Testbakker', 'zaakinfo is publiek leesbaar');
select is(public.public_merchant('test-bakker') ->> 'reward_title', 'Gratis brood', 'beloning staat in de zaakinfo');
select ok(public.public_merchant('test-bakker') -> 'branding' is not null, 'huisstijl staat in de zaakinfo');
select throws_ok($$select public.customer_card('test-bakker')$$, '42501', null, 'zonder sessie geen kaart');
reset role;

-- ---------------------------------------------------------------------
-- Klant 1 registreert
-- ---------------------------------------------------------------------
select pg_temp.login_als('00000000-0000-0000-0000-0000000000c1', true);
select is(public.customer_card('test-bakker'), null, 'nieuwe gsm heeft nog geen kaart');
select throws_ok($$select public.customer_register('test-bakker', 'Sofie', null, null, false)$$,
  '22023', null, 'registreren zonder privacy-akkoord lukt niet');
select throws_ok($$select public.customer_register('test-bakker', 'Sofie', 'geen-mail', null, true)$$,
  '22023', null, 'ongeldig e-mailadres wordt geweigerd');
select throws_ok($$select public.customer_register('test-bakker', 'Sofie', 'sofie@test.local', null, true)$$,
  '22023', null, 'registreren zonder verjaardag lukt niet');
select is((public.customer_register('test-bakker', 'Sofie', 'sofie@test.local', '1990-05-01', true)
           ->> 'stamp_balance')::int, 1, 'na registratie: 1 welkomststempel');
select is((public.customer_register('test-bakker', 'Sofie', 'sofie@test.local', '1990-05-01', true)
           ->> 'stamp_balance')::int, 1, 'tweede keer registreren geeft geen extra stempel');
select is((select count(*)::int from public.customers), 0,
  'klant kan de klantentabel niet rechtstreeks lezen, ook zijn eigen rij niet');
select is((select count(*)::int from public.merchants), 0, 'klant ziet geen zaakgegevens via de tabel');
select throws_ok($$select public.approve_request(gen_random_uuid(), 1)$$, 'P0002', null,
  'klant kan niets goedkeuren');

-- Stempel aanvragen
select isnt(public.request_stamp('test-bakker'), null, 'klant vraagt een stempel aan');
select is(public.request_stamp('test-bakker'),
          (select (public.customer_card('test-bakker') ->> 'pending_request_id')::uuid),
          'een tweede aanvraag hergebruikt de open aanvraag');
select is((select count(*)::int from public.scan_requests), 1, 'klant ziet zijn eigen aanvraag (voor live update)');
select throws_ok($$select public.request_stamp('test-slager')$$, '42501', null,
  'aanvragen bij een zaak waar je niet geregistreerd bent lukt niet');
reset role;

-- Klant 2 bij dezelfde zaak ziet de aanvraag van klant 1 niet
select pg_temp.login_als('00000000-0000-0000-0000-0000000000c2', true);
select throws_ok($$select public.customer_register('test-bakker', 'Indringer', 'SOFIE@test.local', '1985-01-01', true)$$,
  '23505', null, 'hetzelfde e-mailadres kan geen tweede kaart maken');
select lives_ok($$select public.customer_register('test-bakker', 'Jonas', null, '1979-11-30', true)$$,
  'klant 2 registreert zonder e-mail');
select is((select count(*)::int from public.scan_requests), 0, 'klant 2 ziet de aanvraag van klant 1 niet');
reset role;

-- ---------------------------------------------------------------------
-- Andere zaak kan niet goedkeuren
-- ---------------------------------------------------------------------
select set_config('test.req1', (select id::text from public.scan_requests limit 1), true);
select set_config('test.sofie', (select id::text from public.customers where email = 'sofie@test.local'), true);
select pg_temp.login_als('00000000-0000-0000-0000-0000000000b1');
select is((select count(*)::int from public.scan_requests), 0, 'zaak B ziet de aanvraag van zaak A niet');
select throws_ok(
  format('select public.approve_request(%L, 1)', current_setting('test.req1')),
  'P0002', null, 'zaak B kan de aanvraag van zaak A niet goedkeuren');
reset role;

-- ---------------------------------------------------------------------
-- Zaak A keurt goed: 8 broden bovenop 1 welkomststempel = 9
-- ---------------------------------------------------------------------
select pg_temp.login_als('00000000-0000-0000-0000-0000000000a1');
select is((select count(*)::int from public.scan_requests where status = 'pending'), 1, 'kassa ziet de open aanvraag');
select throws_ok(
  format('select public.approve_request(%L, 0)', (select id from public.scan_requests limit 1)),
  '22023', null, 'aantal 0 wordt geweigerd');
select is((public.approve_request((select id from public.scan_requests limit 1), 8) ->> 'stamp_balance')::int, 9,
  '1 + 8 broden = 9 stempels');
select throws_ok(
  format('select public.approve_request(%L, 1)', (select id from public.scan_requests limit 1)),
  'P0001', 'Deze aanvraag is al behandeld', 'een aanvraag kan maar één keer goedgekeurd worden');
reset role;

-- Dezelfde dag nog eens: geweigerd (max 1 aankoop per dag)
select pg_temp.login_als('00000000-0000-0000-0000-0000000000c1', true);
select is((public.customer_card('test-bakker') ->> 'near_reward')::boolean, true, 'bij 9 van 10: bijna-beloning');
select lives_ok($$select public.request_stamp('test-bakker')$$, 'klant vraagt opnieuw aan');
reset role;
select pg_temp.login_als('00000000-0000-0000-0000-0000000000a1');
select throws_ok(
  format('select public.approve_request(%L, 1)',
         (select id from public.scan_requests where status = 'pending' limit 1)),
  'P0001', 'Deze klant kreeg vandaag al stempels', 'maximaal 1 goedgekeurde aankoop per dag');
select lives_ok(
  format('select public.reject_request(%L)', (select id from public.scan_requests where status = 'pending' limit 1)),
  'de kassa kan een aanvraag weigeren');
reset role;

-- Volgende dag: 4 broden bij 9 stempels = 1 gratis brood en 3 stempels
update public.visits set created_at = created_at - interval '1 day';
select pg_temp.login_als('00000000-0000-0000-0000-0000000000a1');
select is(
  public.award_stamps(current_setting('test.sofie')::uuid, 4)
    - 'visit_id' - 'stamps_added' - 'earned_titles',
  '{"stamp_balance": 3, "rewards_earned": 1, "reward_credits": 1}'::jsonb,
  'overschot loopt door: 9 + 4 = 1 gratis brood en 3 stempels');
reset role;

update public.visits set created_at = created_at - interval '1 day';
select pg_temp.login_als('00000000-0000-0000-0000-0000000000a1');
select is(
  (public.award_stamps(current_setting('test.sofie')::uuid, 20) ->> 'reward_credits')::int,
  3, '20 broden in één keer = 2 gratis broden extra');

-- Inwisselen
select is(public.redeem_reward(current_setting('test.sofie')::uuid) ->> 'reward_title',
  'Gratis brood', 'tegoed inwisselen geeft de beloning');
select is((select reward_credits from public.customers where id = current_setting('test.sofie')::uuid), 2, 'tegoed daalt met 1');
select throws_ok(
  format('select public.redeem_reward(%L)', (select id from public.customers where first_name = 'Jonas' and merchant_id = '10000000-0000-0000-0000-00000000000a')),
  'P0001', 'Deze klant heeft geen beloning tegoed', 'zonder tegoed kan je niets inwisselen');
select is((select count(*)::int from public.redemptions), 1, 'de inwisseling is gelogd');
reset role;

-- Zaak B kan niet inwisselen bij klant van A
select pg_temp.login_als('00000000-0000-0000-0000-0000000000b1');
select throws_ok(
  format('select public.redeem_reward(%L)', current_setting('test.sofie')),
  'P0002', null, 'zaak B kan geen beloning van een klant van A inwisselen');
reset role;

select * from finish();
rollback;
