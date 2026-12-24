-- Test: klantenpagina instellen (enkel platformbeheerder) en anonieme feedback.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(24);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000aa1', 'eigenaar-a10@test.local'),
  ('00000000-0000-0000-0000-000000000ab1', 'eigenaar-b10@test.local'),
  ('00000000-0000-0000-0000-000000000aad', 'beheer10@test.local');
insert into public.platform_admins (user_id) values ('00000000-0000-0000-0000-000000000aad');
insert into public.merchants (id, slug, name, branding) values
  ('a0000000-0000-0000-0000-00000000000a', 'test10-cafe', 'Testcafé 10',
   '{"primary_color":"#112233","tagline":"Oud","wallet_logo_url":"https://x.test/w.png","daily_quote":true}'),
  ('a0000000-0000-0000-0000-00000000000b', 'test10-slager', 'Testslager 10', '{}');
insert into public.merchant_members (merchant_id, user_id) values
  ('a0000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000aa1'),
  ('a0000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-000000000ab1');

create or replace function pg_temp.login_als(p_user uuid, p_aal text)
returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;
-- Bewaart een pagina voor het testcafé; p_extra overschrijft velden
create or replace function pg_temp.bewaar(p_extra jsonb, p_shared jsonb default '{}')
returns jsonb language sql as $$
  select public.admin_set_customer_page('a0000000-0000-0000-0000-00000000000a', '{"buttons":[
    {"key":"menu","on":true,"label":"Bekijk de kaart"},{"key":"sparen","on":false},
    {"key":"wifi","on":true},{"key":"feedback","on":true},{"key":"review","on":false}]}'::jsonb || p_extra, p_shared);
$$;

-- Wie mag instellen
select pg_temp.login_als('00000000-0000-0000-0000-000000000aa1', 'aal2');
select throws_ok($$select pg_temp.bewaar('{}')$$, '42501', null, 'eigenaar mag de klantenpagina niet instellen');
select throws_ok($$update public.merchants set customer_page = '{}' where slug = 'test10-cafe'$$,
  '42501', null, 'eigenaar kan de instellingen ook niet rechtstreeks wijzigen');
select pg_temp.login_als('00000000-0000-0000-0000-000000000aad', 'aal1');
select throws_ok($$select pg_temp.bewaar('{}')$$, '42501', null, 'beheerder moet eerst de tweestapscode ingeven');

-- Controles
select pg_temp.login_als('00000000-0000-0000-0000-000000000aad', 'aal2');
select throws_ok($$select pg_temp.bewaar('{"cover_url":"https://evil.test/x.jpg"}')$$, '22023', null, 'foto van een vreemde site geweigerd');
select throws_ok($$select pg_temp.bewaar('{"menu_url":"javascript:alert(1)"}')$$, '22023', null, 'menulink zonder https geweigerd');
select throws_ok($$select pg_temp.bewaar('{"buttons":[{"key":"sparen","on":true}]}')$$, '22023', null, 'ontbrekende knoppen geweigerd');
select throws_ok($$select pg_temp.bewaar('{"buttons":[{"key":"menu"},{"key":"menu"},{"key":"wifi"},{"key":"feedback"},{"key":"review"}]}')$$,
  '22023', null, 'dubbele knop geweigerd');
select throws_ok($$select pg_temp.bewaar('{}', '{"review_url":"http://x.test"}')$$, '22023', null, 'reviewlink zonder https geweigerd');

select lives_ok($$select pg_temp.bewaar(
  '{"cover_url":"https://abc.supabase.co/storage/v1/object/public/logos/test10-cafe/cover-1.jpg",
    "menu_url":"https://cafe.test/menu","wifi_ssid":"Gasten","wifi_password":"geheim123","onbekend":"x"}',
  '{"tagline":"Nieuw","review_url":"https://g.page/r/abc"}')$$, 'geldige instellingen worden bewaard');

-- Wat de klant te zien krijgt
select is(public.public_merchant('test10-cafe') #>> '{customer_page,buttons,0,key}', 'menu', 'gekozen volgorde blijft behouden');
select is(public.public_merchant('test10-cafe') #>> '{customer_page,buttons,0,label}', 'Bekijk de kaart', 'eigen knoptekst bewaard');
select is(public.public_merchant('test10-cafe') #>> '{customer_page,buttons,1,on}', 'true', 'sparen kan niet uitgezet worden');
select ok(not (public.public_merchant('test10-cafe') -> 'customer_page' ? 'onbekend'), 'onbekende velden worden niet bewaard');
select is(public.public_merchant('test10-cafe') #>> '{customer_page,wifi_password}', 'geheim123', 'wifi zichtbaar als de knop aan staat');
select is(public.public_merchant('test10-cafe') -> 'branding',
  '{"primary_color":"#112233","tagline":"Nieuw","review_url":"https://g.page/r/abc","wallet_logo_url":"https://x.test/w.png","daily_quote":true}'::jsonb,
  'slogan en reviewlink aangepast, rest van de huisstijl onaangeroerd');

-- Feedback
set local role anon;
select lives_ok($$select public.leave_feedback('test10-cafe', '  Lekkere koffie!  ')$$, 'feedback kan zonder login');
select throws_ok($$select public.leave_feedback('test10-cafe', ' a ')$$, '22023', null, 'te korte feedback geweigerd');
select throws_ok($$select * from public.feedback$$, '42501', null, 'feedback is niet openbaar leesbaar');
select pg_temp.login_als('00000000-0000-0000-0000-000000000aa1', 'aal1');
select is((select string_agg(message, '|') from public.feedback), 'Lekkere koffie!', 'eigenaar leest de feedback van zijn zaak');
select pg_temp.login_als('00000000-0000-0000-0000-000000000ab1', 'aal1');
select is((select count(*)::int from public.feedback), 0, 'andere eigenaar ziet ze niet');
set local role postgres;
select is((select string_agg(column_name::text, ',' order by column_name) from information_schema.columns
            where table_schema = 'public' and table_name = 'feedback'),
  'created_on,id,merchant_id,message', 'niets over de klant bewaard');

-- Wifi en feedback uit
select pg_temp.login_als('00000000-0000-0000-0000-000000000aad', 'aal2');
select pg_temp.bewaar('{"wifi_ssid":"Gasten","wifi_password":"geheim123","buttons":[{"key":"sparen","on":true},
  {"key":"menu","on":false},{"key":"wifi","on":false},{"key":"feedback","on":false},{"key":"review","on":false}]}');
select ok(not (public.public_merchant('test10-cafe') -> 'customer_page' ?| array['wifi_ssid', 'wifi_password']),
  'wifigegevens blijven verborgen als de knop uit staat');
select throws_ok($$select public.leave_feedback('test10-cafe', 'Hallo daar')$$, '22023', null, 'geen feedback als de knop uit staat');
select lives_ok($$select public.leave_feedback('test10-slager', 'Hallo daar')$$, 'zaak zonder instellingen krijgt de standaardknoppen');

select * from finish();
rollback;
