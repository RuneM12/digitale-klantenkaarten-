-- Test: een nieuwe klant heeft vanaf zijn aanmelding één welkomstcadeau tegoed, enkel af te vinken door de eigen zaak.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(16);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000014a1', 'eigenaar-14a@test.be'),
  ('00000000-0000-0000-0000-0000000014b1', 'eigenaar-14b@test.be'),
  ('00000000-0000-0000-0000-0000000014c3', 'klant-14@test.be');
insert into public.merchants (id, slug, name, welcome_gift) values
  ('14000000-0000-0000-0000-00000000000a', 'cadeau-slager', 'Cadeauslager', 'Gratis burger'),
  ('14000000-0000-0000-0000-00000000000b', 'geen-cadeau', 'Geen cadeau', null);
insert into public.merchant_members (merchant_id, user_id) values
  ('14000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000014a1'),
  ('14000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000014b1');
insert into public.customers (id, merchant_id, first_name) values
  ('14000000-0000-0000-0000-0000000000c1', '14000000-0000-0000-0000-00000000000a', 'Sofie'),
  ('14000000-0000-0000-0000-0000000000c2', '14000000-0000-0000-0000-00000000000b', 'Jan');

create or replace function pg_temp.login_als(p_user uuid)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;
create or replace function pg_temp.cadeau(p_id uuid) returns text language sql as
  'select welcome_gift from public.customers where id = p_id';

select is(pg_temp.cadeau('14000000-0000-0000-0000-0000000000c1'), 'Gratis burger', 'cadeau tegoed meteen na het aanmelden, zonder Wallet-kaart');
insert into public.wallet_passes (customer_id, merchant_id, platform, object_id) values
  ('14000000-0000-0000-0000-0000000000c1', '14000000-0000-0000-0000-00000000000a', 'google', 'g1'),
  ('14000000-0000-0000-0000-0000000000c2', '14000000-0000-0000-0000-00000000000b', 'google', 'g2');
select is(pg_temp.cadeau('14000000-0000-0000-0000-0000000000c1'), 'Gratis burger', 'een Wallet-kaart verandert niets aan het tegoed');
select is(pg_temp.cadeau('14000000-0000-0000-0000-0000000000c2'), null, 'zaak zonder cadeau geeft er geen');

select pg_temp.login_als('00000000-0000-0000-0000-0000000014c3');
select is(public.customer_register('cadeau-slager', 'Lotte', null, '1990-05-01', true) ->> 'welcome_gift', 'Gratis burger',
  'wie zich registreert op de klantenpagina ziet het cadeau meteen');
reset role;
select is((select birthday from public.customers where auth_user_id = '00000000-0000-0000-0000-0000000014c3'), date '2000-05-01', 'het geboortejaar wordt niet bewaard');

select pg_temp.login_als('00000000-0000-0000-0000-0000000014b1');
select throws_ok($$select public.give_welcome_gift('14000000-0000-0000-0000-0000000000c1')$$, 'P0002', null,
  'andere zaak kan het cadeau niet afvinken');
reset role;

select pg_temp.login_als('00000000-0000-0000-0000-0000000014a1');
select throws_ok($$update public.customers set welcome_gift = 'Biefstuk'$$, '42501', null, 'klantfiche kan geen cadeau toekennen');
select throws_ok($$update public.merchants set welcome_gift = 'Biefstuk'$$, '42501', null, 'zaak wijzigt het cadeau niet zelf');
select is(pg_temp.cadeau('14000000-0000-0000-0000-0000000000c1'), 'Gratis burger', 'kassa ziet het cadeau');
select is(public.give_welcome_gift('14000000-0000-0000-0000-0000000000c1') ->> 'gift', 'Gratis burger', 'kassa geeft het cadeau');
select throws_ok($$select public.give_welcome_gift('14000000-0000-0000-0000-0000000000c1')$$, 'P0001', null, 'maar één keer');
select is((select reward_title from public.redemptions where customer_id = '14000000-0000-0000-0000-0000000000c1'),
  'Gratis burger', 'staat in het logboek');
reset role;

insert into public.wallet_passes (customer_id, merchant_id, platform, object_id) values
  ('14000000-0000-0000-0000-0000000000c1', '14000000-0000-0000-0000-00000000000a', 'apple', 'a1');
select is(pg_temp.cadeau('14000000-0000-0000-0000-0000000000c1'), null, 'nieuwe Wallet-kaart geeft geen tweede cadeau');

-- Met medewerkers aan: pincode verplicht
update public.merchants set staff_mode = true where id = '14000000-0000-0000-0000-00000000000a';
update public.customers set welcome_gift = 'Gratis burger' where id = '14000000-0000-0000-0000-0000000000c1';
select pg_temp.login_als('00000000-0000-0000-0000-0000000014a1');
select throws_ok($$select public.give_welcome_gift('14000000-0000-0000-0000-0000000000c1')$$, '42501', null, 'medewerker moet aangemeld zijn');
reset role;
select is(pg_temp.cadeau('14000000-0000-0000-0000-0000000000c1'), 'Gratis burger', 'cadeau blijft staan na weigering');
select ok(not has_function_privilege('anon', 'public.give_welcome_gift(uuid, text)', 'execute'), 'niet zonder login');

select * from finish();
rollback;
