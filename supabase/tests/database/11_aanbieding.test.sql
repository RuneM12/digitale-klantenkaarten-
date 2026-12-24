-- Test: de aanbieding op de klantenpagina, enkel voor eigen klanten en zolang ze loopt.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000011c1', null),
  ('00000000-0000-0000-0000-0000000011c2', null);
insert into public.merchants (id, slug, name) values
  ('11000000-0000-0000-0000-00000000000a', 'test11-bakker', 'Testbakker 11'),
  ('11000000-0000-0000-0000-00000000000b', 'test11-slager', 'Testslager 11');
insert into public.customers (id, merchant_id, first_name, auth_user_id) values
  ('11000000-0000-0000-0000-0000000000c1', '11000000-0000-0000-0000-00000000000a', 'Anna', '00000000-0000-0000-0000-0000000011c1'),
  ('11000000-0000-0000-0000-0000000000c2', '11000000-0000-0000-0000-00000000000b', 'Bram', '00000000-0000-0000-0000-0000000011c2');
insert into public.merchant_messages (merchant_id, title, body, created_at, show_until) values
  ('11000000-0000-0000-0000-00000000000a', 'Oud', 'Verlopen', now() - interval '5 days', current_date - 3),
  ('11000000-0000-0000-0000-00000000000a', 'Kerstbrood', 'Vanaf morgen!', now() - interval '1 day', current_date + 2);

create or replace function pg_temp.login_als(p_user uuid)
returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

select pg_temp.login_als('00000000-0000-0000-0000-0000000011c1');
select is(public.customer_offer('test11-bakker') ->> 'title', 'Kerstbrood', 'klant ziet de lopende aanbieding');
select is(public.customer_offer('test11-slager'), null, 'geen aanbieding van een zaak waar hij geen klant is');

select pg_temp.login_als('00000000-0000-0000-0000-0000000011c2');
select is(public.customer_offer('test11-bakker'), null, 'klant van een andere zaak ziet niets');
select is(public.customer_offer('test11-slager'), null, 'geen berichten: niets te tonen');

set local role anon;
select throws_ok($$select public.customer_offer('test11-bakker')$$, '42501', null, 'niet zonder sessie');

set local role postgres;
update public.merchant_messages set show_until = current_date - 2 where title = 'Kerstbrood';
select pg_temp.login_als('00000000-0000-0000-0000-0000000011c1');
select is(public.customer_offer('test11-bakker'), null, 'een verlopen aanbieding verdwijnt');

-- De ochtendtaak neemt ook zaken mee met een verlopen bericht op een kaart (hier zonder pg_net: enkel dat ze blijft werken)
set local role postgres;
insert into public.merchant_messages (merchant_id, title, body)
values ('11000000-0000-0000-0000-00000000000b', 'Vandaag', 'Enkel vandaag');
select is((select show_until from public.merchant_messages where title = 'Vandaag'),
  (now() at time zone 'Europe/Brussels')::date, 'standaard enkel vandaag zichtbaar');
insert into public.wallet_passes (customer_id, merchant_id, platform, object_id, offer_title, offer_text, offer_until)
values ('11000000-0000-0000-0000-0000000000c1', '11000000-0000-0000-0000-00000000000a', 'apple', 'a1', 'Oud', 'Oud: Verlopen', current_date - 2);
select lives_ok($$select private.queue_daily_quotes()$$, 'ochtendtaak werkt met een verlopen bericht');

select * from finish();
rollback;
