-- Test: correcties met reden, logboek en medewerkers met pincode.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(29);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000003a1', 'eigenaar-a3@test.local'),
  ('00000000-0000-0000-0000-0000000003b1', 'eigenaar-b3@test.local');
insert into public.merchants (id, slug, name, stamp_goal) values
  ('30000000-0000-0000-0000-00000000000a', 'test3-bakker', 'Testbakker 3', 10),
  ('30000000-0000-0000-0000-00000000000b', 'test3-slager', 'Testslager 3', 10);
insert into public.merchant_members (merchant_id, user_id) values
  ('30000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000003a1'),
  ('30000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000003b1');
insert into public.customers (id, merchant_id, first_name, stamp_balance) values
  ('31000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-00000000000a', 'Anna', 5),
  ('31000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-00000000000b', 'Bram', 2);

create or replace function pg_temp.login_als(p_user uuid)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

-- ---------------------------------------------------------------------
-- Correcties (medewerkersoptie uit)
-- ---------------------------------------------------------------------
select pg_temp.login_als('00000000-0000-0000-0000-0000000003a1');
select throws_ok($$select public.adjust_stamps('31000000-0000-0000-0000-000000000001', 2, '')$$,
  '22023', null, 'correctie zonder reden lukt niet');
select throws_ok($$select public.adjust_stamps('31000000-0000-0000-0000-000000000001', -6, 'te veel')$$,
  '22023', null, 'saldo kan niet onder 0');
select throws_ok($$select public.adjust_stamps('31000000-0000-0000-0000-000000000001', 5, 'kaart vol')$$,
  '22023', null, 'een correctie maakt de kaart niet vol');
select is((public.adjust_stamps('31000000-0000-0000-0000-000000000001', 2, 'Vergeten bij vorig bezoek')
           ->> 'stamp_balance')::int, 7, 'correctie +2: van 5 naar 7');
select is((public.adjust_stamps('31000000-0000-0000-0000-000000000001', -1, 'Dubbel gescand')
           ->> 'stamp_balance')::int, 6, 'correctie -1: van 7 naar 6');
select is((select count(*)::int from public.adjustments where customer_id = '31000000-0000-0000-0000-000000000001'), 2,
  'beide correcties staan in de tabel');
select throws_ok($$select public.adjust_stamps('31000000-0000-0000-0000-000000000002', 1, 'Indringer')$$,
  'P0002', null, 'geen correctie bij een klant van een andere zaak');
select throws_ok($$update public.customers set stamp_balance = 9 where id = '31000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'saldo kan niet rechtstreeks aangepast worden');
select lives_ok($$update public.customers set first_name = 'Anna-Lies', birthday = '1990-02-03'
                  where id = '31000000-0000-0000-0000-000000000001'$$, 'klantgegevens aanpassen mag');

-- Logboek
select is((select count(*)::int from public.activity_log('30000000-0000-0000-0000-00000000000a')), 2,
  'logboek toont de 2 correcties');
select is((select detail from public.activity_log('30000000-0000-0000-0000-00000000000a') limit 1),
  'Dubbel gescand', 'nieuwste regel bovenaan, met de reden');
select throws_ok($$select * from public.activity_log('30000000-0000-0000-0000-00000000000b')$$,
  '42501', null, 'geen logboek van een andere zaak');

-- ---------------------------------------------------------------------
-- Medewerkers
-- ---------------------------------------------------------------------
select throws_ok($$insert into public.staff (merchant_id, display_name) values ('30000000-0000-0000-0000-00000000000a', 'X')$$,
  '42501', null, 'medewerkers enkel via de functies (niet rechtstreeks)');
select throws_ok($$update public.merchants set staff_mode = true where id = '30000000-0000-0000-0000-00000000000a'$$,
  '42501', null, 'de optie enkel via de functie');
select throws_ok($$select public.set_staff_mode('30000000-0000-0000-0000-00000000000a', true)$$,
  '22023', null, 'optie aanzetten zonder beheerder lukt niet');
select throws_ok($$select public.save_staff('30000000-0000-0000-0000-00000000000a', null, 'Lien', '12')$$,
  '22023', null, 'pincode moet 4 tot 6 cijfers zijn');

select set_config('test.lien', public.save_staff('30000000-0000-0000-0000-00000000000a', null, 'Lien', '1234', true)::text, true);
select set_config('test.tom', public.save_staff('30000000-0000-0000-0000-00000000000a', null, 'Tom', '5678', false)::text, true);
select lives_ok($$select public.set_staff_mode('30000000-0000-0000-0000-00000000000a', true)$$,
  'optie aan met een beheerder');

select throws_ok($$select public.adjust_stamps('31000000-0000-0000-0000-000000000001', 1, 'Zonder aanmelding')$$,
  '42501', null, 'met de optie aan: niets zonder kassasessie');
select is((public.staff_unlock(current_setting('test.tom')::uuid, '0000') ->> 'ok')::boolean, false,
  'verkeerde pincode wordt geweigerd');

select set_config('test.tok_tom', public.staff_unlock(current_setting('test.tom')::uuid, '5678') ->> 'token', true);
select set_config('test.tok_lien', public.staff_unlock(current_setting('test.lien')::uuid, '1234') ->> 'token', true);
select isnt(current_setting('test.tok_tom'), '', 'juiste pincode geeft een kassasessie');

select is((public.adjust_stamps('31000000-0000-0000-0000-000000000001', 1, 'Correctie door Tom',
           current_setting('test.tok_tom')) ->> 'stamp_balance')::int, 7, 'kassier mag corrigeren met zijn sessie');
select is((select staff from public.activity_log('30000000-0000-0000-0000-00000000000a', 1, null,
           current_setting('test.tok_lien'))), 'Tom', 'logboek toont welke medewerker het deed');
select throws_ok(format($$select * from public.activity_log('30000000-0000-0000-0000-00000000000a', 10, null, %L)$$,
  current_setting('test.tok_tom')), '42501', null, 'kassier ziet het volledige logboek niet');
select is((select count(*)::int from public.activity_log('30000000-0000-0000-0000-00000000000a', 10,
           '31000000-0000-0000-0000-000000000001', current_setting('test.tok_tom'))), 3,
  'kassier ziet wel de geschiedenis van een klant');
select throws_ok(format($$select public.save_staff('30000000-0000-0000-0000-00000000000a', %L, 'Tom', null, true, true, %L)$$,
  current_setting('test.tom'), current_setting('test.tok_tom')), '42501', null, 'kassier kan zichzelf geen beheerder maken');
select throws_ok(format($$select public.save_staff('30000000-0000-0000-0000-00000000000a', %L, 'Lien', null, false, true, %L)$$,
  current_setting('test.lien'), current_setting('test.tok_lien')), '22023', null, 'laatste beheerder kan niet verdwijnen');

select public.staff_lock(current_setting('test.tok_tom'));
select throws_ok(format($$select public.adjust_stamps('31000000-0000-0000-0000-000000000001', 1, 'na afmelden', %L)$$,
  current_setting('test.tok_tom')), '42501', null, 'na afmelden werkt de sessie niet meer');
reset role;

-- Een sessie van zaak A werkt niet bij zaak B
select pg_temp.login_als('00000000-0000-0000-0000-0000000003b1');
select throws_ok(format($$select public.adjust_stamps('31000000-0000-0000-0000-000000000001', 1, 'Indringer', %L)$$,
  current_setting('test.tok_lien')), 'P0002', null, 'andere zaak kan de sessie niet gebruiken');
reset role;

-- Blokkering na 5 foute pogingen
select pg_temp.login_als('00000000-0000-0000-0000-0000000003a1');
select public.staff_unlock(current_setting('test.tom')::uuid, '0000') from generate_series(1, 5);
select throws_ok(format($$select public.staff_unlock(%L, '5678')$$, current_setting('test.tom')),
  'P0001', null, 'na 5 foute pogingen even geblokkeerd, ook met de juiste pincode');
reset role;

select * from finish();
rollback;
