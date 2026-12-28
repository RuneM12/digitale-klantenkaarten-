-- Test: de kassa ziet nieuwe aanmeldingen, openstaande beloningen en cadeaus, de lopende aanbieding
-- en de Wallet-stand van elke klant. Enkel van de eigen zaak.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000019a1', 'eigenaar-19a@test.be'),
  ('00000000-0000-0000-0000-0000000019b1', 'eigenaar-19b@test.be'),
  ('00000000-0000-0000-0000-0000000019c1', null),
  ('00000000-0000-0000-0000-0000000019c2', null),
  ('00000000-0000-0000-0000-0000000019c3', null);
insert into public.merchants (id, slug, name, welcome_gift) values
  ('19000000-0000-0000-0000-00000000000a', 'test19-slager', 'Testslager 19', 'Gratis burger'),
  ('19000000-0000-0000-0000-00000000000b', 'test19-ander', 'Andere zaak 19', null);
insert into public.merchant_members (merchant_id, user_id) values
  ('19000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000019a1'),
  ('19000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000019b1');
insert into public.customers (id, merchant_id, first_name, auth_user_id, created_at) values
  ('19100000-0000-0000-0000-000000000001', '19000000-0000-0000-0000-00000000000a', 'Anna', '00000000-0000-0000-0000-0000000019c1', now()),
  ('19100000-0000-0000-0000-000000000002', '19000000-0000-0000-0000-00000000000a', 'Bram', '00000000-0000-0000-0000-0000000019c2', now() - interval '2 days'),
  ('19100000-0000-0000-0000-000000000003', '19000000-0000-0000-0000-00000000000a', 'Cas', '00000000-0000-0000-0000-0000000019c3', now() - interval '2 days'),
  ('19100000-0000-0000-0000-000000000004', '19000000-0000-0000-0000-00000000000a', 'Door de zaak', null, now());

create or replace function pg_temp.login_als(p_user uuid)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;
create or replace function pg_temp.soorten() returns text language sql as $$
  select string_agg((e ->> 'kind') || ':' || (e ->> 'first_name') || coalesce(':' || (e ->> 'title'), ''), ',' order by e ->> 'kind')
    from jsonb_array_elements(public.cashier_feed('19000000-0000-0000-0000-00000000000a') -> 'events') e
$$;

select pg_temp.login_als('00000000-0000-0000-0000-0000000019a1');
select is(pg_temp.soorten(), 'signup:Anna', 'enkel nieuwe klanten die zich zelf aanmeldden');
select is(public.cashier_feed('19000000-0000-0000-0000-00000000000a') -> 'offer', 'null'::jsonb, 'geen aanbieding');
select is(public.customer_wallet_states('19000000-0000-0000-0000-00000000000a'), '{}'::jsonb, 'nog niemand in Wallet');
reset role;

insert into public.customer_rewards (merchant_id, customer_id, title, threshold, card_round, redeemed_at) values
  ('19000000-0000-0000-0000-00000000000a', '19100000-0000-0000-0000-000000000002', '5 % korting', 5, 0, null),
  ('19000000-0000-0000-0000-00000000000a', '19100000-0000-0000-0000-000000000002', '10 % korting', 10, 0, now());
insert into public.wallet_passes (customer_id, merchant_id, platform, object_id) values
  ('19100000-0000-0000-0000-000000000001', '19000000-0000-0000-0000-00000000000a', 'apple', 'test19-a'),
  ('19100000-0000-0000-0000-000000000002', '19000000-0000-0000-0000-00000000000a', 'google', 'test19-b'),
  ('19100000-0000-0000-0000-000000000003', '19000000-0000-0000-0000-00000000000a', 'google', 'test19-c');
update public.customers set welcome_gift = null where first_name in ('Bram', 'Cas') and merchant_id = '19000000-0000-0000-0000-00000000000a';
insert into public.merchant_messages (merchant_id, title, body) values
  ('19000000-0000-0000-0000-00000000000a', 'BBQ-week', 'Tweede worst gratis');

select pg_temp.login_als('00000000-0000-0000-0000-0000000019a1');
select is(pg_temp.soorten(), 'gift:Anna:Gratis burger,reward:Bram:5 % korting,signup:Anna',
  'open beloning en welkomstcadeau erbij, een ingewisselde beloning niet');
select is(public.cashier_feed('19000000-0000-0000-0000-00000000000a') -> 'offer' ->> 'title', 'BBQ-week', 'lopende aanbieding');
select is(public.customer_wallet_states('19000000-0000-0000-0000-00000000000a'),
  '{"19100000-0000-0000-0000-000000000002": "unconfirmed", "19100000-0000-0000-0000-000000000003": "unconfirmed"}'::jsonb,
  'Apple: enkel op de knop getikt telt niet. Google: nog niet bevestigd');
reset role;

insert into public.apple_registrations (device_id, customer_id, push_token) values
  ('toestel19', '19100000-0000-0000-0000-000000000001', 'token');
update public.wallet_passes set saved = true where object_id = 'test19-b';
update public.wallet_passes set saved = false where object_id = 'test19-c';
select pg_temp.login_als('00000000-0000-0000-0000-0000000019a1');
select is(public.customer_wallet_states('19000000-0000-0000-0000-00000000000a'),
  '{"19100000-0000-0000-0000-000000000001": "apple", "19100000-0000-0000-0000-000000000002": "google"}'::jsonb,
  'bewaarde kaarten staan in Wallet, een verwijderde niet');

select pg_temp.login_als('00000000-0000-0000-0000-0000000019b1');
select throws_ok($$select public.cashier_feed('19000000-0000-0000-0000-00000000000a')$$, '42501', null, 'andere zaak ziet de meldingen niet');
select throws_ok($$select public.customer_wallet_states('19000000-0000-0000-0000-00000000000a')$$, '42501', null, 'andere zaak ziet de Wallet-stand niet');
select pg_temp.login_als('00000000-0000-0000-0000-0000000019c1');
select throws_ok($$select public.cashier_feed('19000000-0000-0000-0000-00000000000a')$$, '42501', null, 'een klant ziet de meldingen niet');
reset role;
select ok(not has_function_privilege('anon', 'public.cashier_feed(uuid)', 'execute'), 'meldingen niet zonder login');
select ok(not has_function_privilege('anon', 'public.customer_wallet_states(uuid)', 'execute'), 'Wallet-stand niet zonder login');

select * from finish();
rollback;
