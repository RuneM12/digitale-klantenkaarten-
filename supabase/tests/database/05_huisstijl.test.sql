-- Test: huisstijl instellen (enkel platformbeheerder met tweestapsverificatie).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(21);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000005a1', 'eigenaar-a5@test.local'),
  ('00000000-0000-0000-0000-0000000005ad', 'beheer5@test.local');
insert into public.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000005ad');
insert into public.merchants (id, slug, name, branding) values
  ('50000000-0000-0000-0000-00000000000a', 'test5-kapper', 'Testkapper 5', '{"wallet_logo_url": "https://x.test/w.png"}');
insert into public.merchant_members (merchant_id, user_id) values
  ('50000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000005a1');
insert into public.rewards (merchant_id, kind, threshold, title) values
  ('50000000-0000-0000-0000-00000000000a', 'stamps', 10, 'Gratis knipbeurt');

create or replace function pg_temp.login_als(p_user uuid, p_aal text)
returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

select is((select public from storage.buckets where id = 'logos'), true, 'opslag logos bestaat en is openbaar leesbaar');

-- Eigenaar van de zaak mag de huisstijl niet zelf wijzigen
select pg_temp.login_als('00000000-0000-0000-0000-0000000005a1', 'aal2');
select throws_ok($$select public.admin_set_branding('50000000-0000-0000-0000-00000000000a', '{"primary_color":"#112233"}')$$,
  '42501', null, 'eigenaar mag de huisstijl niet wijzigen');

-- Beheerder zonder tweestapscode: geweigerd
select pg_temp.login_als('00000000-0000-0000-0000-0000000005ad', 'aal1');
select throws_ok($$select public.admin_set_branding('50000000-0000-0000-0000-00000000000a', '{"primary_color":"#112233"}')$$,
  '42501', null, 'beheerder moet eerst de tweestapscode ingeven');

-- Beheerder met tweestapscode
select pg_temp.login_als('00000000-0000-0000-0000-0000000005ad', 'aal2');
select throws_ok($$select public.admin_set_branding('50000000-0000-0000-0000-00000000000a', '{"primary_color":"rood"}')$$,
  '22023', null, 'ongeldige kleur geweigerd');
select throws_ok($$select public.admin_set_branding('50000000-0000-0000-0000-00000000000a', '{"logo_url":"https://evil.test/x.png"}')$$,
  '22023', null, 'logo van een vreemde site geweigerd');
select throws_ok($$select public.admin_set_branding('50000000-0000-0000-0000-00000000000a', '{"website_url":"javascript:alert(1)"}')$$,
  '22023', null, 'websitelink zonder https geweigerd');
select throws_ok($$select public.admin_set_branding('50000000-0000-0000-0000-00000000000a', '{"review_url":"https://x.test/\"><b>"}')$$,
  '22023', null, 'reviewlink met HTML-tekens geweigerd');
select throws_ok($$select public.admin_set_branding('50000000-0000-0000-0000-00000000000a', '{"stamp_icon":"<b>raket</b>"}')$$,
  '22023', null, 'ongeldig stempel-icoon geweigerd');
select throws_ok($$select public.admin_set_branding('50000000-0000-0000-0000-00000000000a', '{"stamp_emoji":"<b>"}')$$,
  '22023', null, 'gewone tekst als emoji geweigerd');
select throws_ok($$select public.admin_set_branding('50000000-0000-0000-0000-00000000000a', '{"card_photo_url":"https://evil.test/x.jpg"}')$$,
  '22023', null, 'kaartfoto van een vreemde site geweigerd');
select is(public.admin_set_branding('50000000-0000-0000-0000-00000000000a', '{"stamp_emoji":"🍔"}') ->> 'stamp_emoji',
  '🍔', 'emoji wordt bewaard');
select is(public.admin_set_branding('50000000-0000-0000-0000-00000000000a', '{"stamp_emoji":"❤️"}') ->> 'stamp_emoji',
  '❤️', 'samengestelde emoji wordt bewaard');
select is(public.admin_set_branding('50000000-0000-0000-0000-00000000000a',
  '{"card_photo_url":"https://abc.supabase.co/storage/v1/object/public/logos/test5-kapper/kaart-1.jpg"}') ->> 'card_photo_url',
  'https://abc.supabase.co/storage/v1/object/public/logos/test5-kapper/kaart-1.jpg', 'kaartfoto uit eigen opslag wordt bewaard');
select lives_ok($$select public.admin_set_branding('50000000-0000-0000-0000-00000000000a',
  '{"website_url":"https://kapper.test","review_url":"https://g.page/r/abc/review","primary_color":"#AA3300","accent_color":"#fff8f0","tagline":"Knippen met liefde","onbekend":"x","stamp_icon":"schaar",
    "logo_url":"https://abc.supabase.co/storage/v1/object/public/logos/test5-kapper/logo-1.png",
    "logo_text":{"title":"Testkapper","subtitle":"sinds 1990"}}', 'Gratis knipbeurt + koffie')$$,
  'geldige huisstijl wordt bewaard');

select pg_temp.login_als('00000000-0000-0000-0000-0000000005a1', 'aal1');
select is((select branding ->> 'primary_color' from public.merchants where id = '50000000-0000-0000-0000-00000000000a'),
  '#aa3300', 'kleur bewaard (kleine letters)');
select is((select (branding ->> 'website_url') || ' ' || (branding ->> 'review_url') from public.merchants where id = '50000000-0000-0000-0000-00000000000a'),
  'https://kapper.test https://g.page/r/abc/review', 'links naar website en reviews bewaard');
select is((select branding ->> 'stamp_icon' from public.merchants where id = '50000000-0000-0000-0000-00000000000a'),
  'schaar', 'stempel-icoon bewaard');
select ok(not ((select branding from public.merchants where id = '50000000-0000-0000-0000-00000000000a') ? 'onbekend'),
  'onbekende velden worden niet bewaard');
select is((select branding ->> 'wallet_logo_url' from public.merchants where id = '50000000-0000-0000-0000-00000000000a'),
  'https://x.test/w.png', 'apart Wallet-logo blijft behouden');
select is((select title from public.rewards where merchant_id = '50000000-0000-0000-0000-00000000000a'),
  'Gratis knipbeurt + koffie', 'naam van de beloning aangepast');

-- Nieuwe zaak zonder beloning: het scherm maakt er een aan
select pg_temp.login_als('00000000-0000-0000-0000-0000000005ad', 'aal2');
insert into public.merchants (id, slug, name) values ('50000000-0000-0000-0000-00000000000b', 'test5-nieuw', 'Nieuwe zaak 5');
select public.admin_set_branding('50000000-0000-0000-0000-00000000000b', '{}', 'Gratis koffie');
select is((select title || '@' || threshold from public.rewards where merchant_id = '50000000-0000-0000-0000-00000000000b'),
  'Gratis koffie@10', 'beloning aangemaakt voor een nieuwe zaak');

select * from finish();
rollback;
