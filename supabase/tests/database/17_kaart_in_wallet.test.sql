-- Test: de klantenpagina weet of de kaart van deze klant al in Wallet staat.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000017c1', null),
  ('00000000-0000-0000-0000-0000000017c2', null);
insert into public.merchants (id, slug, name, stamp_goal) values
  ('17000000-0000-0000-0000-00000000000a', 'test17-bakker', 'Testbakker 17', 10);
insert into public.customers (id, merchant_id, first_name, auth_user_id) values
  ('17100000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-00000000000a', 'Anna', '00000000-0000-0000-0000-0000000017c1'),
  ('17100000-0000-0000-0000-000000000002', '17000000-0000-0000-0000-00000000000a', 'Bram', '00000000-0000-0000-0000-0000000017c2');

create or replace function pg_temp.login_als(p_user uuid)
returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

select pg_temp.login_als('00000000-0000-0000-0000-0000000017c1');
select is(public.customer_wallet_status('test17-bakker'), '{"apple": false, "google": false}'::jsonb, 'nog geen kaart');

set local role postgres;
insert into public.wallet_passes (customer_id, merchant_id, platform, object_id) values
  ('17100000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-00000000000a', 'apple', 'test17');
select pg_temp.login_als('00000000-0000-0000-0000-0000000017c1');
select is(public.customer_wallet_status('test17-bakker') ->> 'apple', 'false', 'enkel op de knop getikt: de knop blijft');

set local role postgres;
insert into public.apple_registrations (device_id, customer_id, push_token) values
  ('toestel17', '17100000-0000-0000-0000-000000000001', 'token');
select pg_temp.login_als('00000000-0000-0000-0000-0000000017c1');
select is(public.customer_wallet_status('test17-bakker') ->> 'apple', 'true', 'toegevoegd op de iPhone: de knop mag weg');

select pg_temp.login_als('00000000-0000-0000-0000-0000000017c2');
select is(public.customer_wallet_status('test17-bakker') ->> 'apple', 'false', 'een andere klant ziet enkel zijn eigen stand');

set local role postgres;
delete from public.apple_registrations where device_id = 'toestel17';
select pg_temp.login_als('00000000-0000-0000-0000-0000000017c1');
select is(public.customer_wallet_status('test17-bakker') ->> 'apple', 'false', 'uit Wallet verwijderd: de knop komt terug');
select is(public.customer_wallet_status('bestaat-niet'), null, 'onbekende zaak: niets');

set local role postgres;
set local role anon;
select throws_ok($$select public.customer_wallet_status('test17-bakker')$$, '42501', null, 'zonder sessie geen toegang');
reset role;

select * from finish();
rollback;
