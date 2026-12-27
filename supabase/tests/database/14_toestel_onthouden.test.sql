-- Test: een vaste klant krijgt zijn kaart terug nadat de browser zijn sessie vergat.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(18);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000014c1', null),   -- eerste sessie van de gsm
  ('00000000-0000-0000-0000-0000000014c2', null),   -- nieuwe sessie van dezelfde gsm
  ('00000000-0000-0000-0000-0000000014c3', null);   -- een andere gsm
insert into public.merchants (id, slug, name, stamp_goal, welcome_stamps) values
  ('14000000-0000-0000-0000-00000000000a', 'toestel-bakker', 'Bakker', 10, 1),
  ('14000000-0000-0000-0000-00000000000b', 'toestel-slager', 'Slager', 10, 0);

create or replace function pg_temp.login_als(p_user uuid)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;


set local role anon;
select throws_ok($$select public.customer_device(repeat('a', 43))$$, '42501', null, 'zonder sessie lukt niets');
reset role;

select pg_temp.login_als('00000000-0000-0000-0000-0000000014c1');
select throws_ok($$select public.customer_device('kort')$$, '22023', null, 'ongeldige sleutel wordt geweigerd');
select is(public.customer_device(repeat('a', 43)), '{"remembered": false, "restored": 0}'::jsonb,
  'zonder kaart wordt er niets onthouden');
select lives_ok($$select public.customer_register('toestel-bakker', 'Sofie', 'sofie14@test.local', '1990-05-01', true)$$, 'registreren');
select is(public.customer_device(repeat('a', 43)), '{"remembered": true, "restored": 0}'::jsonb, 'met kaart wel');
select isnt(public.request_stamp('toestel-bakker'), null, 'aanvraag staat open');
select throws_ok($$select * from private.customer_devices$$, '42501', null, 'klant kan de tabel niet lezen');
reset role;
select is((select count(*)::int from private.customer_devices where token_hash like '%' || repeat('a', 43) || '%'), 0,
  'de sleutel zelf wordt niet bewaard');

-- Een andere gsm geraakt er niet in
select pg_temp.login_als('00000000-0000-0000-0000-0000000014c3');
select is(public.customer_device(repeat('b', 43)), '{"remembered": false, "restored": 0}'::jsonb, 'andere sleutel geeft niets');
select is(public.customer_card('toestel-bakker'), null, 'andere gsm ziet geen kaart');
reset role;

-- Safari vergat de sessie: nieuwe login, zelfde cookie
select pg_temp.login_als('00000000-0000-0000-0000-0000000014c2');
select is(public.customer_card('toestel-bakker'), null, 'nieuwe sessie kent de kaart eerst niet');
select is((public.customer_device(repeat('a', 43)) ->> 'restored')::int, 1, 'de cookie haalt de kaart terug');
select is(public.customer_card('toestel-bakker') ->> 'first_name', 'Sofie', 'de vaste klant is herkend');
select is((select count(*)::int from public.scan_requests), 1, 'open aanvraag blijft zichtbaar');
select is(public.customer_device(repeat('a', 43)), '{"remembered": true, "restored": 0}'::jsonb, 'tweede keer verandert er niets');
reset role;

-- De huidige login heeft bij die zaak al een kaart: die blijft
select pg_temp.login_als('00000000-0000-0000-0000-0000000014c3');
select lives_ok($$select public.customer_register('toestel-bakker', 'Jonas', null, '1979-11-30', true)$$, 'andere klant registreert');
select is((public.customer_device(repeat('a', 43)) ->> 'restored')::int, 0, 'geen tweede kaart bij dezelfde zaak');
select is(public.customer_card('toestel-bakker') ->> 'first_name', 'Jonas', 'de eigen kaart blijft staan');
reset role;

select * from finish();
rollback;
