-- Test: welkomstcadeau, een beloning bij 5 en bij 10 stempels, daarna opnieuw vanaf nul.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(38);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000016a1', 'eigenaar-16a@test.be'),
  ('00000000-0000-0000-0000-0000000016b1', 'eigenaar-16b@test.be'),
  ('00000000-0000-0000-0000-0000000016c1', 'klant-16@test.be'),
  ('00000000-0000-0000-0000-0000000016f1', 'beheer-16@test.be');
insert into public.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000016f1');
insert into public.merchants (id, slug, name, max_visits_per_day) values
  ('16000000-0000-0000-0000-00000000000a', 'stand-slager', 'Standslager', 20),
  ('16000000-0000-0000-0000-00000000000b', 'stand-ander', 'Andere zaak', 20);
insert into public.merchant_members (merchant_id, user_id) values
  ('16000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000016a1'),
  ('16000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000016b1');
insert into public.customers (id, merchant_id, first_name, auth_user_id) values
  ('16000000-0000-0000-0000-0000000000c1', '16000000-0000-0000-0000-00000000000a', 'Sofie', '00000000-0000-0000-0000-0000000016c1'),
  ('16000000-0000-0000-0000-0000000000c2', '16000000-0000-0000-0000-00000000000b', 'Jan', null);

create or replace function pg_temp.login_als(p_user uuid, p_aal text default 'aal1')
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;
create or replace function pg_temp.stempel(p_count int) returns text language sql as $$
  select concat_ws('|', r ->> 'stamp_balance', r ->> 'reward_credits', r ->> 'earned_titles')
    from public.award_stamps('16000000-0000-0000-0000-0000000000c1', p_count) r $$;

-- Instellen: enkel de beheerder met tweestapsverificatie
select pg_temp.login_als('00000000-0000-0000-0000-0000000016a1');
select throws_ok($$select public.admin_set_rewards('16000000-0000-0000-0000-00000000000a', '[{"threshold":10,"title":"Gratis alles"}]')$$,
  '42501', null, 'eigenaar stelt de beloningen niet zelf in');
select pg_temp.login_als('00000000-0000-0000-0000-0000000016f1');
select throws_ok($$select public.admin_set_rewards('16000000-0000-0000-0000-00000000000a', '[{"threshold":10,"title":"Gratis alles"}]')$$,
  '42501', null, 'beheerder zonder tweestapsverificatie wordt geweigerd');
select pg_temp.login_als('00000000-0000-0000-0000-0000000016f1', 'aal2');
select throws_ok($$select public.admin_set_rewards('16000000-0000-0000-0000-00000000000a', '[{"threshold":5,"title":"5 % korting"}]')$$,
  '22023', null, 'een beloning bij de volle kaart is verplicht');
select throws_ok($$select public.admin_set_rewards('16000000-0000-0000-0000-00000000000a', '[{"threshold":10,"title":"Een"},{"threshold":10,"title":"Twee"}]')$$,
  '22023', null, 'geen twee beloningen bij dezelfde stand');
select throws_ok($$select public.admin_set_rewards('16000000-0000-0000-0000-00000000000a', '[{"threshold":11,"title":"Te ver"},{"threshold":10,"title":"Vol"}]')$$,
  '22023', null, 'niet voorbij de volle kaart');
select lives_ok($$select public.admin_set_rewards('16000000-0000-0000-0000-00000000000a',
  '[{"threshold":5,"title":"5 % korting"},{"threshold":10,"title":"10 % korting"}]', 'Gratis burger', 25)$$, 'beheerder stelt ze in');
select throws_ok($$select public.admin_set_rewards('16000000-0000-0000-0000-00000000000a', '[{"threshold":10,"title":"Vol"}]', null, 0)$$,
  '22023', null, 'geen stempel per € 0');
reset role;
select is((public.public_merchant('stand-slager') ->> 'euro_per_stamp')::int, 25, '1 stempel per € 25 bewaard');
select is(public.public_merchant('stand-slager') -> 'rewards',
  '[{"threshold": 5, "title": "5 % korting"}, {"threshold": 10, "title": "10 % korting"}]'::jsonb, 'klantenpagina kent beide beloningen');
select is(public.public_merchant('stand-slager') ->> 'reward_title', '10 % korting', 'hoofdbeloning is die van de volle kaart');

-- Welkomstcadeau (Sofie bestond al vóór het cadeau ingesteld werd; toekennen bij aanmelding: zie test 14)
update public.customers set welcome_gift = 'Gratis burger' where id = '16000000-0000-0000-0000-0000000000c1';
insert into public.wallet_passes (customer_id, merchant_id, platform, object_id) values
  ('16000000-0000-0000-0000-0000000000c1', '16000000-0000-0000-0000-00000000000a', 'google', 'g16');
select pg_temp.login_als('00000000-0000-0000-0000-0000000016c1');
select is(public.customer_card('stand-slager') ->> 'welcome_gift', 'Gratis burger', 'nieuwe klant ziet zijn welkomstcadeau');
select is(public.customer_card('stand-slager') -> 'next_reward', '{"title": "5 % korting", "threshold": 5}'::jsonb, 'eerst op weg naar 5 stempels');

-- Sparen
select pg_temp.login_als('00000000-0000-0000-0000-0000000016a1');
select is(pg_temp.stempel(4), '4|0|[]', '4 stempels: nog niets');
select is(pg_temp.stempel(1), '5|1|["5 % korting"]', '5 stempels: 5 % korting, kaart loopt door');
select lives_ok($$select public.adjust_stamps('16000000-0000-0000-0000-0000000000c1', -1, 'vergissing')$$, 'correctie naar 4');
select is(pg_temp.stempel(1), '5|1|[]', 'opnieuw aan 5: geen tweede keer dezelfde beloning');
select is(public.redeem_reward('16000000-0000-0000-0000-0000000000c1') ->> 'reward_title', '5 % korting', 'inwisselen aan de kassa');
select is((select stamp_balance from public.customers where id = '16000000-0000-0000-0000-0000000000c1'), 5, 'inwisselen kost geen stempels');
select throws_ok($$select public.redeem_reward('16000000-0000-0000-0000-0000000000c1')$$, 'P0001', null, 'maar één keer inwisselen');
select is(pg_temp.stempel(5), '0|1|["10 % korting"]', '10 stempels: 10 % korting en terug naar nul');
select is(pg_temp.stempel(5), '5|2|["5 % korting"]', 'volgende kaart: opnieuw 5 % bij 5 stempels');
select is(pg_temp.stempel(11), '6|4|["10 % korting", "5 % korting"]', 'overschot telt door, ook over de volle kaart heen');

-- Bedrag intikken: de database rekent, niet de browser
select throws_ok($$select public.award_stamps('16000000-0000-0000-0000-0000000000c1', 9, null, 24.99)$$, '22023', null, 'onder € 25 geen stempel');
select is(public.award_stamps('16000000-0000-0000-0000-0000000000c1', 9, null, 62.50) ->> 'stamps_added', '2', '€ 62,50 = 2 stempels');
select is((select amount from public.visits where customer_id = '16000000-0000-0000-0000-0000000000c1' and amount is not null), 62.50, 'bedrag bewaard bij het bezoek');
select is((select detail from public.activity_log('16000000-0000-0000-0000-00000000000a') where detail like '€%'), '€ 62,50', 'bedrag staat in het logboek');

-- Zelf kiezen welke beloning
select is(public.redeem_reward('16000000-0000-0000-0000-0000000000c1', null,
    (select id from public.customer_rewards where customer_id = '16000000-0000-0000-0000-0000000000c1' and title = '5 % korting'
        and redeemed_at is null order by earned_at limit 1)) ->> 'reward_title',
  '5 % korting', 'de kassa kiest welke beloning');
select is((select count(*)::int from public.customer_rewards where redeemed_at is null and customer_id = '16000000-0000-0000-0000-0000000000c1'),
  (select reward_credits from public.customers where id = '16000000-0000-0000-0000-0000000000c1'), 'teller en lijst blijven gelijk');
select throws_ok($$insert into public.customer_rewards (merchant_id, customer_id, title, threshold, card_round)
  values ('16000000-0000-0000-0000-00000000000a', '16000000-0000-0000-0000-0000000000c1', 'Biefstuk', 1, 99)$$, '42501', null,
  'niemand geeft zichzelf een beloning');
select throws_ok($$select * from public.reward_tiers('16000000-0000-0000-0000-00000000000a')$$, '42501', null, 'hulpfunctie enkel voor de server');

-- Afscherming
select pg_temp.login_als('00000000-0000-0000-0000-0000000016b1');
select throws_ok($$select public.award_stamps('16000000-0000-0000-0000-0000000000c2', 1, null, 50)$$, '22023', null, 'zaak zonder bedrag per stempel');
select is((select count(*)::int from public.customer_rewards), 0, 'andere zaak ziet geen beloningen');
select throws_ok($$select public.redeem_reward('16000000-0000-0000-0000-0000000000c1')$$, 'P0002', null, 'andere zaak kan niets inwisselen');
select is(public.award_stamps('16000000-0000-0000-0000-0000000000c2', 10) ->> 'earned_titles', '["Beloning"]',
  'zaak zonder ingestelde beloning: volle kaart telt toch');
select pg_temp.login_als('00000000-0000-0000-0000-0000000016c1');
select is((select count(*)::int from public.customer_rewards), 0, 'klant leest de tabel niet rechtstreeks');
select is(jsonb_array_length(public.customer_card('stand-slager') -> 'open_rewards'), 3, 'klant ziet zijn open beloningen op de kaart');

-- Naam aanpassen: verdiende beloningen houden hun naam
select pg_temp.login_als('00000000-0000-0000-0000-0000000016f1', 'aal2');
select public.admin_set_rewards('16000000-0000-0000-0000-00000000000a', '[{"threshold":10,"title":"Gratis steak"}]');
reset role;
select is((select count(*)::int from public.customer_rewards where title = 'Gratis steak'), 0, 'verdiende beloningen houden hun naam');
select is(public.public_merchant('stand-slager') -> 'welcome_gift', 'null'::jsonb, 'leeg welkomstcadeau zet het uit');

select * from finish();
rollback;
