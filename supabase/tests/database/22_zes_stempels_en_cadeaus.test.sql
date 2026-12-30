-- Test: aantal stempels per kaart wijzigen, stempels bijtellen voorbij de volle kaart, en losse cadeaus.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(18);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000022a1', 'eigenaar-22a@test.be'),
  ('00000000-0000-0000-0000-0000000022b1', 'eigenaar-22b@test.be'),
  ('00000000-0000-0000-0000-0000000022f1', 'beheer-22@test.be');
insert into public.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000022f1');
insert into public.merchants (id, slug, name) values
  ('22000000-0000-0000-0000-00000000000a', 'zes-bakker', 'Zesbakker'),
  ('22000000-0000-0000-0000-00000000000b', 'zes-ander', 'Andere zaak');
insert into public.merchant_members (merchant_id, user_id) values
  ('22000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000022a1'),
  ('22000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000022b1');
insert into public.rewards (merchant_id, kind, threshold, title) values
  ('22000000-0000-0000-0000-00000000000a', 'stamps', 10, 'Gratis brood');
insert into public.customers (id, merchant_id, first_name, stamp_balance) values
  ('22000000-0000-0000-0000-0000000000c1', '22000000-0000-0000-0000-00000000000a', 'Sofie', 8),
  ('22000000-0000-0000-0000-0000000000c2', '22000000-0000-0000-0000-00000000000a', 'Jonas', 3),
  ('22000000-0000-0000-0000-0000000000c3', '22000000-0000-0000-0000-00000000000b', 'Marc', 8);

create or replace function pg_temp.stand(p_id text) returns text language sql security definer as $$
  select concat_ws('|', stamp_balance, card_round, reward_credits) from public.customers
   where id = ('22000000-0000-0000-0000-0000000000' || p_id)::uuid $$;

-- Van 10 naar 6 stempels
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000022f1","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$select public.admin_set_rewards('22000000-0000-0000-0000-00000000000a', '[{"threshold":6,"title":"Gratis brood"}]')$$,
  'beheerder zet de kaart op 6 stempels');
select is((public.public_merchant('zes-bakker') ->> 'stamp_goal')::int, 6, 'de kaart heeft 6 stempels');
select is(pg_temp.stand('c1'), '2|1|1', '8 stempels: beloning gekregen en 2 stempels op de volgende kaart');
select is(pg_temp.stand('c2'), '3|0|0', '3 stempels: niets veranderd');
select is(pg_temp.stand('c3'), '8|0|0', 'andere zaak: niets veranderd');
select is((public.public_merchant('zes-ander') ->> 'stamp_goal')::int, 10, 'andere zaak houdt haar 10 stempels');
select throws_ok($$select private.set_stamp_goal('22000000-0000-0000-0000-00000000000a', 1)$$, '42501', null, 'hulpfunctie enkel voor de server');

-- Stempels bijtellen tot voorbij de volle kaart, ook als de klant vandaag al stempels kreeg
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000022a1","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$select public.award_stamps('22000000-0000-0000-0000-0000000000c2', 1)$$, 'stempel aan de kassa');
select throws_ok($$select public.award_stamps('22000000-0000-0000-0000-0000000000c2', 1)$$, 'P0001', null, 'geen tweede keer vandaag via de kassa');
select is(public.adjust_stamps('22000000-0000-0000-0000-0000000000c2', 3, 'grote bestelling'),
  '{"stamp_balance": 1, "earned_titles": ["Gratis brood"]}'::jsonb, 'wel via de klantfiche: kaart vol, beloning, 1 stempel over');
select is(pg_temp.stand('c2'), '1|1|1', 'beloning staat klaar');

-- Los cadeau
select throws_ok($$select public.give_customer_gift('22000000-0000-0000-0000-0000000000c2', ' ')$$, '22023', null, 'cadeau zonder naam lukt niet');
select is(public.give_customer_gift('22000000-0000-0000-0000-0000000000c2', ' Gratis koffie ') ->> 'gift', 'Gratis koffie', 'los cadeau geven');
select is(public.give_customer_gift('22000000-0000-0000-0000-0000000000c2', 'Gratis koffie') ->> 'gift', 'Gratis koffie', 'nog een cadeau kan altijd');
select is(public.adjust_stamps('22000000-0000-0000-0000-0000000000c2', -1, 'terug') ->> 'stamp_balance', '0', 'stempels aftrekken');
select is(pg_temp.stand('c2'), '0|1|3', 'cadeaus blijven staan als er stempels af gaan');
select is((select count(*)::int from public.activity_log('22000000-0000-0000-0000-00000000000a') where kind = 'gift'), 2, 'cadeaus staan in het logboek');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000022b1","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$select public.give_customer_gift('22000000-0000-0000-0000-0000000000c2', 'Indringer')$$, 'P0002', null, 'geen cadeau aan een klant van een andere zaak');

select * from finish();
rollback;
