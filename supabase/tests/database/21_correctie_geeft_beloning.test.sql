-- Test: een correctie die een drempel passeert geeft de beloning, en terugdraaien neemt ze weer weg.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(13);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000021a1', 'eigenaar-21@test.be');
insert into public.merchants (id, slug, name, max_visits_per_day) values
  ('21000000-0000-0000-0000-00000000000a', 'correctie-slager', 'Correctieslager', 20);
insert into public.merchant_members (merchant_id, user_id) values
  ('21000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000021a1');
insert into public.rewards (merchant_id, kind, threshold, title) values
  ('21000000-0000-0000-0000-00000000000a', 'stamps', 5, '5 % korting'),
  ('21000000-0000-0000-0000-00000000000a', 'stamps', 10, '10 % korting');
insert into public.customers (id, merchant_id, first_name) values
  ('21000000-0000-0000-0000-0000000000c1', '21000000-0000-0000-0000-00000000000a', 'Sofie');

create or replace function pg_temp.correctie(p_delta int) returns text language sql as $$
  select concat_ws('|', r ->> 'stamp_balance', r ->> 'earned_titles')
    from public.adjust_stamps('21000000-0000-0000-0000-0000000000c1', p_delta, 'test correctie') r $$;
create or replace function pg_temp.tegoed() returns text language sql as $$
  select c.reward_credits || '|' || (select count(*) from public.customer_rewards r where r.customer_id = c.id and r.redeemed_at is null)
    from public.customers c where c.id = '21000000-0000-0000-0000-0000000000c1' $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000021a1","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;

select is(pg_temp.correctie(4), '4|[]', 'naar 4: nog niets verdiend');
select is(pg_temp.correctie(1), '5|["5 % korting"]', 'naar 5 via een correctie: 5 % korting');
select is(pg_temp.tegoed(), '1|1', 'de korting staat klaar');
select is(pg_temp.correctie(1), '6|[]', 'naar 6: geen tweede korting');
select is(pg_temp.correctie(-2), '4|[]', 'terug naar 4');
select is(pg_temp.tegoed(), '0|0', 'de korting vervalt als de stempels er niet meer zijn');
select is(pg_temp.correctie(3), '7|["5 % korting"]', 'opnieuw voorbij 5: korting is er weer');
select is(public.redeem_reward('21000000-0000-0000-0000-0000000000c1') ->> 'reward_title', '5 % korting', 'inwisselen');
select is(pg_temp.correctie(-4), '3|[]', 'aftrekken na het inwisselen');
select is(pg_temp.correctie(3), '6|[]', 'een ingewisselde korting komt niet terug');
select is(public.award_stamps('21000000-0000-0000-0000-0000000000c1', 9) ->> 'earned_titles', '["10 % korting", "5 % korting"]',
  'volle kaart en 5 stempels op de volgende');
select is(pg_temp.correctie(-5), '0|[]', 'volgende kaart terug naar 0');
select is((select string_agg(title, ',') from public.customer_rewards
            where customer_id = '21000000-0000-0000-0000-0000000000c1' and redeemed_at is null),
  '10 % korting', 'de korting van de vorige, volle kaart blijft staan');

select * from finish();
rollback;
