-- Test: handelaar A ziet en wijzigt niets van handelaar B.
-- Draaien: supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(28);

-- ---------------------------------------------------------------------
-- Testdata (als superuser, dus zonder RLS)
-- ---------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'eigenaar-a@test.local'),
  ('00000000-0000-0000-0000-0000000000b1', 'eigenaar-b@test.local'),
  ('00000000-0000-0000-0000-0000000000ad', 'beheerder@test.local'),
  ('00000000-0000-0000-0000-0000000000cc', 'zomaar@test.local');

insert into public.merchants (id, slug, name) values
  ('10000000-0000-0000-0000-00000000000a', 'zaak-a', 'Zaak A'),
  ('10000000-0000-0000-0000-00000000000b', 'zaak-b', 'Zaak B');

insert into public.merchant_members (merchant_id, user_id) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a1'),
  ('10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000b1');

insert into public.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000ad');

insert into public.customers (id, merchant_id, first_name, email, stamp_balance) values
  ('20000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000a', 'Klant A', 'a@klant.local', 3),
  ('20000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-00000000000b', 'Klant B', 'b@klant.local', 5);

insert into public.staff (merchant_id, display_name, pin_hash) values
  ('10000000-0000-0000-0000-00000000000a', 'Medewerker A', extensions.crypt('1234', extensions.gen_salt('bf')));

insert into public.rewards (merchant_id, kind, threshold, title) values
  ('10000000-0000-0000-0000-00000000000a', 'stamps', 10, 'Gratis brood'),
  ('10000000-0000-0000-0000-00000000000b', 'stamps', 10, 'Gratis koffie');

insert into public.visits (merchant_id, customer_id, stamps) values
  ('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000a', 1),
  ('10000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-00000000000b', 1);

-- Hulpje om in te loggen als een bepaalde gebruiker
create or replace function pg_temp.login_als(p_user uuid, p_aal text default 'aal1')
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Niet ingelogd (anon) ziet niets
-- ---------------------------------------------------------------------
set local role anon;
select throws_ok('select * from public.customers', '42501', null, 'anon mag klanten niet lezen');
select throws_ok('select * from public.merchants', '42501', null, 'anon mag handelaars niet lezen');
reset role;

-- ---------------------------------------------------------------------
-- 2. Eigenaar A
-- ---------------------------------------------------------------------
select pg_temp.login_als('00000000-0000-0000-0000-0000000000a1');

select results_eq('select name from public.merchants', $$values ('Zaak A')$$,
  'eigenaar A ziet enkel zijn eigen zaak');
select results_eq('select first_name from public.customers', $$values ('Klant A')$$,
  'eigenaar A ziet enkel zijn eigen klanten');
select results_eq('select title from public.rewards', $$values ('Gratis brood')$$,
  'eigenaar A ziet enkel zijn eigen beloningen');
select is((select count(*)::int from public.visits), 1, 'eigenaar A ziet enkel zijn eigen bezoeken');
select is((select count(*)::int from public.merchant_members), 1, 'eigenaar A ziet enkel zijn eigen lidmaatschap');
select results_eq('select name from public.my_merchants()', $$values ('Zaak A')$$,
  'my_merchants geeft enkel zaak A');

-- Wijzigen bij B heeft geen effect
update public.customers set first_name = 'Gehackt' where id = '20000000-0000-0000-0000-00000000000b';
update public.merchants set name = 'Gehackt' where id = '10000000-0000-0000-0000-00000000000b';

select throws_ok(
  $$insert into public.customers (merchant_id, first_name) values ('10000000-0000-0000-0000-00000000000b', 'Indringer')$$,
  '42501', null, 'eigenaar A kan geen klant toevoegen bij B');
select lives_ok(
  $$insert into public.customers (merchant_id, first_name) values ('10000000-0000-0000-0000-00000000000a', 'Nieuwe klant')$$,
  'eigenaar A kan wel een klant toevoegen bij A');
select throws_ok(
  $$update public.customers set stamp_balance = 99 where id = '20000000-0000-0000-0000-00000000000a'$$,
  '42501', null, 'saldo kan niet rechtstreeks vanuit de app gewijzigd worden');
select throws_ok(
  $$insert into public.visits (merchant_id, customer_id, stamps) values ('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000a', 5)$$,
  '42501', null, 'bezoeken kunnen niet rechtstreeks vanuit de app toegevoegd worden');
select throws_ok('select pin_hash from public.staff', '42501', null, 'pincode-hash is niet leesbaar');
select lives_ok('select id, display_name from public.staff', 'medewerkerslijst zonder pincode is wel leesbaar');
select throws_ok(
  $$insert into public.merchants (slug, name) values ('nieuwe-zaak', 'Nieuwe zaak')$$,
  '42501', null, 'een eigenaar kan geen nieuwe zaak aanmaken');
select throws_ok(
  $$update public.merchants set slug = 'andere-link' where id = '10000000-0000-0000-0000-00000000000a'$$,
  '42501', null, 'een eigenaar kan de link (slug) niet wijzigen');
select lives_ok(
  $$update public.merchants set branding = '{"primary_color":"#8B5E34"}' where id = '10000000-0000-0000-0000-00000000000a'$$,
  'een eigenaar kan zijn huisstijl wijzigen');
select throws_ok(
  $$insert into public.merchant_members (merchant_id, user_id) values ('10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000a1')$$,
  '42501', null, 'een eigenaar kan zichzelf niet aan een andere zaak koppelen');
select throws_ok(
  $$insert into public.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000a1')$$,
  '42501', null, 'een eigenaar kan zichzelf geen beheerder maken');
reset role;

select is((select first_name from public.customers where id = '20000000-0000-0000-0000-00000000000b'), 'Klant B',
  'klant van B is niet gewijzigd door A');
select is((select name from public.merchants where id = '10000000-0000-0000-0000-00000000000b'), 'Zaak B',
  'zaak B is niet gewijzigd door A');

-- ---------------------------------------------------------------------
-- 3. Ingelogd zonder zaak ziet niets
-- ---------------------------------------------------------------------
select pg_temp.login_als('00000000-0000-0000-0000-0000000000cc');
select is((select count(*)::int from public.customers), 0, 'login zonder zaak ziet geen klanten');
select is((select count(*)::int from public.merchants), 0, 'login zonder zaak ziet geen handelaars');
reset role;

-- ---------------------------------------------------------------------
-- 4. Beheerder: enkel na tweestapsverificatie
-- ---------------------------------------------------------------------
select pg_temp.login_als('00000000-0000-0000-0000-0000000000ad', 'aal1');
select is((select count(*)::int from public.merchants), 0, 'beheerder zonder tweestapsverificatie ziet niets');
select is((public.am_i_platform_admin() ->> 'mfa_ok')::boolean, false, 'am_i_platform_admin meldt dat tweestapsverificatie ontbreekt');
reset role;

select pg_temp.login_als('00000000-0000-0000-0000-0000000000ad', 'aal2');
select is((select count(*)::int from public.merchants where slug in ('zaak-a', 'zaak-b')), 2,
  'beheerder met tweestapsverificatie ziet alle zaken');
select is((select count(*)::int from public.customers
           where merchant_id in ('10000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000b')), 3,
  'beheerder met tweestapsverificatie ziet alle klanten (support)');
select lives_ok(
  $$insert into public.merchants (slug, name) values ('zaak-c', 'Zaak C')$$,
  'beheerder kan een zaak aanmaken');
reset role;

select * from finish();
rollback;
