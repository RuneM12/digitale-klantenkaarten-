-- Test: elke nieuwe klant met een Wallet-kaart krijgt één welkomstmail, enkel als de zaak die optie heeft.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000013a1', 'eigenaar-13@test.be'),
  ('00000000-0000-0000-0000-0000000013f1', 'beheer-13@test.be');
insert into public.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000013f1');
insert into public.merchants (id, slug, name) values
  ('13000000-0000-0000-0000-00000000000a', 'mail-slager', 'Mailslager'),
  ('13000000-0000-0000-0000-00000000000b', 'mail-bakker', 'Mailbakker');
insert into public.merchant_members (merchant_id, user_id) values
  ('13000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000013a1');
insert into public.merchant_welcome_mail (merchant_id, subject, body) values
  ('13000000-0000-0000-0000-00000000000a', 'Welkom {{voornaam}}', 'Hallo {{voornaam}}');
insert into public.customers (id, merchant_id, first_name, email) values
  ('13000000-0000-0000-0000-0000000000c1', '13000000-0000-0000-0000-00000000000a', 'Sofie', 'sofie@test.be'),
  ('13000000-0000-0000-0000-0000000000c2', '13000000-0000-0000-0000-00000000000a', 'Zonder mail', null),
  ('13000000-0000-0000-0000-0000000000c3', '13000000-0000-0000-0000-00000000000a', 'Oude klant', 'oud@test.be'),
  ('13000000-0000-0000-0000-0000000000c4', '13000000-0000-0000-0000-00000000000b', 'Andere zaak', 'ander@test.be');
insert into public.wallet_passes (customer_id, merchant_id, platform, object_id, created_at) values
  ('13000000-0000-0000-0000-0000000000c3', '13000000-0000-0000-0000-00000000000a', 'google', 'o3', now() - interval '1 day'),
  ('13000000-0000-0000-0000-0000000000c4', '13000000-0000-0000-0000-00000000000b', 'google', 'o4', now());

create or replace function pg_temp.login_als(p_user uuid, p_aal text)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

-- Enkel de platformbeheerder met tweestapsverificatie zet ze aan
select pg_temp.login_als('00000000-0000-0000-0000-0000000013a1', 'aal1');
select throws_ok($$select public.admin_set_welcome_mail('13000000-0000-0000-0000-00000000000a', true)$$, '42501', null,
  'eigenaar zet de welkomstmail niet zelf aan');
select throws_ok($$update public.merchant_welcome_mail set enabled_at = now()$$, '42501', null, 'ook niet rechtstreeks in de tabel');
select is((select count(*)::int from public.merchant_welcome_mail), 0, 'eigenaar ziet de instelling niet');
select throws_ok('select * from public.welcome_mails', '42501', null, 'verzendlijst niet leesbaar in de browser');
select throws_ok($$select public.claim_welcome_mail('13000000-0000-0000-0000-0000000000c1')$$, '42501', null,
  'claimen enkel door de serverfunctie');
reset role;
select pg_temp.login_als('00000000-0000-0000-0000-0000000013f1', 'aal1');
select throws_ok($$select public.admin_set_welcome_mail('13000000-0000-0000-0000-00000000000a', true)$$, '42501', null,
  'beheerder zonder tweestapsverificatie wordt geweigerd');
reset role;

-- Optie uit: niets
insert into public.wallet_passes (customer_id, merchant_id, platform, object_id) values
  ('13000000-0000-0000-0000-0000000000c2', '13000000-0000-0000-0000-00000000000a', 'google', 'o2');
select is(public.claim_welcome_mail('13000000-0000-0000-0000-0000000000c2'), null, 'optie uit = geen mail');

select pg_temp.login_als('00000000-0000-0000-0000-0000000013f1', 'aal2');
select lives_ok($$select public.admin_set_welcome_mail('13000000-0000-0000-0000-00000000000a', true)$$, 'beheerder zet ze aan');
select throws_ok($$select public.admin_set_welcome_mail('13000000-0000-0000-0000-00000000000b', true)$$, 'P0002', null,
  'zonder tekst kan ze niet aan');
reset role;

select is(public.claim_welcome_mail('13000000-0000-0000-0000-0000000000c1'), null, 'zonder Wallet-kaart nog geen mail');
select lives_ok($$insert into public.wallet_passes (customer_id, merchant_id, platform, object_id) values
  ('13000000-0000-0000-0000-0000000000c1', '13000000-0000-0000-0000-00000000000a', 'google', 'o1')$$, 'kaart maken lukt met de mail aan');
select is(public.claim_welcome_mail('13000000-0000-0000-0000-0000000000c1') ->> 'first_name', 'Sofie', 'nieuwe klant krijgt de mail');
select is(public.claim_welcome_mail('13000000-0000-0000-0000-0000000000c1'), null, 'maar één keer');
select is(public.claim_welcome_mail('13000000-0000-0000-0000-0000000000c2'), null, 'zonder e-mailadres geen mail');
select is(public.claim_welcome_mail('13000000-0000-0000-0000-0000000000c3'), null, 'klant van vóór het aanzetten krijgt geen mail');

-- Mislukt: na 10 minuten opnieuw. Verstuurd: nooit opnieuw.
update public.welcome_mails set claimed_at = now() - interval '11 minutes', last_error = 'Resend 500';
select isnt(public.claim_welcome_mail('13000000-0000-0000-0000-0000000000c1'), null, 'mislukte mail mag opnieuw');
update public.welcome_mails set claimed_at = now() - interval '11 minutes', sent_at = now();
select is(public.claim_welcome_mail('13000000-0000-0000-0000-0000000000c1'), null, 'verstuurde mail nooit opnieuw');

select * from finish();
rollback;
