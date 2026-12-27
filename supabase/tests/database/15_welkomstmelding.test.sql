-- Test: elke nieuwe klant met een Wallet-kaart krijgt één welkomstmelding, enkel als de zaak die optie heeft.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(16);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000015a1', 'eigenaar-15@test.be'),
  ('00000000-0000-0000-0000-0000000015f1', 'beheer-15@test.be');
insert into public.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000015f1');
insert into public.merchants (id, slug, name) values
  ('15000000-0000-0000-0000-00000000000a', 'meld-slager', 'Meldslager'),
  ('15000000-0000-0000-0000-00000000000b', 'meld-bakker', 'Meldbakker');
insert into public.merchant_members (merchant_id, user_id) values
  ('15000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000015a1');
insert into public.merchant_welcome_push (merchant_id, title, body) values
  ('15000000-0000-0000-0000-00000000000a', 'Welkom!', 'Gratis burger.');
insert into public.customers (id, merchant_id, first_name) values
  ('15000000-0000-0000-0000-0000000000c1', '15000000-0000-0000-0000-00000000000a', 'Sofie'),
  ('15000000-0000-0000-0000-0000000000c3', '15000000-0000-0000-0000-00000000000a', 'Oude klant'),
  ('15000000-0000-0000-0000-0000000000c4', '15000000-0000-0000-0000-00000000000b', 'Andere zaak');
insert into public.wallet_passes (customer_id, merchant_id, platform, object_id, created_at) values
  ('15000000-0000-0000-0000-0000000000c3', '15000000-0000-0000-0000-00000000000a', 'google', 'o3', now() - interval '1 day'),
  ('15000000-0000-0000-0000-0000000000c4', '15000000-0000-0000-0000-00000000000b', 'google', 'o4', now());

create or replace function pg_temp.login_als(p_user uuid, p_aal text)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

-- Enkel de platformbeheerder met tweestapsverificatie zet ze aan
select pg_temp.login_als('00000000-0000-0000-0000-0000000015a1', 'aal1');
select throws_ok($$select public.admin_set_welcome_push('15000000-0000-0000-0000-00000000000a', true)$$, '42501', null,
  'eigenaar zet de melding niet zelf aan');
select throws_ok($$update public.merchant_welcome_push set enabled_at = now()$$, '42501', null, 'ook niet rechtstreeks in de tabel');
select is((select count(*)::int from public.merchant_welcome_push), 0, 'eigenaar ziet de instelling niet');
select throws_ok('select * from public.welcome_pushes', '42501', null, 'verzendlijst niet leesbaar in de browser');
select throws_ok($$select public.claim_welcome_push('15000000-0000-0000-0000-0000000000c1', 'google')$$, '42501', null,
  'claimen enkel door de serverfunctie');
reset role;
select pg_temp.login_als('00000000-0000-0000-0000-0000000015f1', 'aal1');
select throws_ok($$select public.admin_set_welcome_push('15000000-0000-0000-0000-00000000000a', true)$$, '42501', null,
  'beheerder zonder tweestapsverificatie wordt geweigerd');
reset role;

select is(public.claim_welcome_push('15000000-0000-0000-0000-0000000000c3', 'google'), null, 'optie uit = geen melding');

select pg_temp.login_als('00000000-0000-0000-0000-0000000015f1', 'aal2');
select lives_ok($$select public.admin_set_welcome_push('15000000-0000-0000-0000-00000000000a', true)$$, 'beheerder zet ze aan');
select throws_ok($$select public.admin_set_welcome_push('15000000-0000-0000-0000-00000000000b', true)$$, 'P0002', null,
  'zonder tekst kan ze niet aan');
reset role;

select is(public.claim_welcome_push('15000000-0000-0000-0000-0000000000c1', 'google'), null, 'zonder Wallet-kaart geen melding');
insert into public.wallet_passes (customer_id, merchant_id, platform, object_id) values
  ('15000000-0000-0000-0000-0000000000c1', '15000000-0000-0000-0000-00000000000a', 'google', 'o1'),
  ('15000000-0000-0000-0000-0000000000c1', '15000000-0000-0000-0000-00000000000a', 'apple', 'a1');
select is(public.claim_welcome_push('15000000-0000-0000-0000-0000000000c1', 'google'),
  '{"title": "Welkom!", "body": "Gratis burger.", "object_id": "o1"}'::jsonb, 'nieuwe klant krijgt de melding, ook zonder e-mailadres');
select is(public.claim_welcome_push('15000000-0000-0000-0000-0000000000c1', 'google'), null, 'maar één keer');
select is(public.claim_welcome_push('15000000-0000-0000-0000-0000000000c1', 'apple'), null, 'ook niet via de tweede kaart');
select is(public.claim_welcome_push('15000000-0000-0000-0000-0000000000c3', 'google'), null, 'kaart van vóór het aanzetten: geen melding');
select is(public.claim_welcome_push('15000000-0000-0000-0000-0000000000c4', 'google'), null, 'andere zaak zonder melding');

-- Mislukt: de serverfunctie geeft vrij
delete from public.welcome_pushes;
select isnt(public.claim_welcome_push('15000000-0000-0000-0000-0000000000c1', 'apple'), null, 'na een mislukking mag het opnieuw');

select * from finish();
rollback;
