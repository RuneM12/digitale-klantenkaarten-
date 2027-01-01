-- Test: per zaak kiezen hoe de klant zijn stempels krijgt (zelf aanvragen, QR-code scannen of allebei).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(18);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000023a1', 'eigenaar-23@test.be'),
  ('00000000-0000-0000-0000-0000000023c1', 'klant-23@test.be'),
  ('00000000-0000-0000-0000-0000000023f1', 'beheer-23@test.be');
insert into public.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000023f1');
insert into public.merchants (id, slug, name, stamp_goal, welcome_stamps) values
  ('23000000-0000-0000-0000-00000000000a', 'manier-bakker', 'Manierbakker', 10, 0);
insert into public.merchant_members (merchant_id, user_id) values
  ('23000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000023a1');

create or replace function pg_temp.login_als(p_user uuid, p_aal text default 'aal1')
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

-- Standaard verandert er niets
select is((select count(*)::int from public.merchants where stamp_method <> 'both'), 0, 'standaard allebei, voor elke zaak');
select is(public.public_merchant('manier-bakker') ->> 'stamp_method', 'both', 'de klantenpagina kent de keuze');

select pg_temp.login_als('00000000-0000-0000-0000-0000000023c1');
select lives_ok($$select public.customer_register('manier-bakker', 'Sofie', null, '1990-03-14', true)$$, 'klant maakt een kaart');
select lives_ok($$select public.request_stamp('manier-bakker')$$, 'allebei: zelf aanvragen kan');
select throws_ok($$select public.admin_set_stamp_method('23000000-0000-0000-0000-00000000000a', 'scan')$$, '42501', null,
  'een klant kiest niet');

-- Enkel de beheerder met tweestapsverificatie
select pg_temp.login_als('00000000-0000-0000-0000-0000000023a1');
select throws_ok($$select public.admin_set_stamp_method('23000000-0000-0000-0000-00000000000a', 'scan')$$, '42501', null,
  'de eigenaar kiest niet zelf');
select throws_ok($$update public.merchants set stamp_method = 'scan'$$, '42501', null, 'ook niet rechtstreeks in de tabel');
select pg_temp.login_als('00000000-0000-0000-0000-0000000023f1');
select throws_ok($$select public.admin_set_stamp_method('23000000-0000-0000-0000-00000000000a', 'scan')$$, '42501', null,
  'beheerder zonder tweestapsverificatie wordt geweigerd');
select pg_temp.login_als('00000000-0000-0000-0000-0000000023f1', 'aal2');
select throws_ok($$select public.admin_set_stamp_method('23000000-0000-0000-0000-00000000000a', 'iets')$$, '22023', null, 'enkel een gekende keuze');
select throws_ok($$select public.admin_set_stamp_method(gen_random_uuid(), 'scan')$$, 'P0002', null, 'onbekende zaak');
select lives_ok($$select public.admin_set_stamp_method('23000000-0000-0000-0000-00000000000a', 'scan')$$, 'beheerder kiest scannen');

-- Enkel scannen: zelf aanvragen gaat niet meer, ook niet vanaf een oude, nog open pagina
select pg_temp.login_als('00000000-0000-0000-0000-0000000023c1');
select is(public.public_merchant('manier-bakker') ->> 'stamp_method', 'scan', 'de klantenpagina volgt');
select throws_ok($$select public.request_stamp('manier-bakker')$$, '22023', 'Toon de QR-code op uw kaart aan de kassa',
  'scannen: zelf aanvragen wordt geweigerd');

-- Een aanvraag van net voor de wijziging kan de kassa nog goedkeuren
select pg_temp.login_als('00000000-0000-0000-0000-0000000023a1');
select lives_ok($$select public.approve_request((select id from public.scan_requests
  where merchant_id = '23000000-0000-0000-0000-00000000000a'), 1)$$, 'open aanvraag nog goed te keuren');
select is((select stamp_balance from public.customers where merchant_id = '23000000-0000-0000-0000-00000000000a'), 1, 'stempel gegeven');

-- Enkel zelf aanvragen
select pg_temp.login_als('00000000-0000-0000-0000-0000000023f1', 'aal2');
select lives_ok($$select public.admin_set_stamp_method('23000000-0000-0000-0000-00000000000a', 'request')$$, 'beheerder kiest zelf aanvragen');
select pg_temp.login_als('00000000-0000-0000-0000-0000000023c1');
select lives_ok($$select public.request_stamp('manier-bakker')$$, 'zelf aanvragen kan weer');
reset role;
select is((select count(*)::int from public.scan_requests where merchant_id = '23000000-0000-0000-0000-00000000000a' and status = 'pending'),
  1, 'de aanvraag staat in de wachtrij');

select * from finish();
rollback;
