-- Test: elke klant krijgt een eigen, vast nummer; de kassa vindt er enkel eigen klanten mee.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(9);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000020a1', 'eigenaar-20a@test.be'),
  ('00000000-0000-0000-0000-0000000020b1', 'eigenaar-20b@test.be');
insert into public.merchants (id, slug, name) values
  ('20000000-0000-0000-0000-00000000000a', 'test20-slager', 'Testslager 20'),
  ('20000000-0000-0000-0000-00000000000b', 'test20-ander', 'Andere zaak 20');
insert into public.merchant_members (merchant_id, user_id) values
  ('20000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000020a1'),
  ('20000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000020b1');
insert into public.customers (id, merchant_id, first_name) values
  ('20100000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-00000000000a', 'Anna');
insert into public.customers (merchant_id, first_name)
  select '20000000-0000-0000-0000-00000000000a', 'Klant ' || n from generate_series(1, 500) n;

select matches((select card_number from public.customers where id = '20100000-0000-0000-0000-000000000001'),
  '^[1-9][0-9]{5}$', 'zes cijfers');
select is((select count(distinct card_number)::int from public.customers where merchant_id = '20000000-0000-0000-0000-00000000000a'),
  501, 'iedereen een ander nummer');
select is((select count(*)::int from public.customers where card_number is null), 0, 'ook bestaande klanten hebben een nummer');

create temp table nr as select card_number from public.customers where id = '20100000-0000-0000-0000-000000000001';
grant select on nr to authenticated;
update public.customers set card_number = '123456' where id = '20100000-0000-0000-0000-000000000001';
select is((select card_number from public.customers where id = '20100000-0000-0000-0000-000000000001'),
  (select card_number from nr), 'het nummer verandert nooit');
select isnt((select card_number from public.customers where first_name = 'Klant 1' and merchant_id = '20000000-0000-0000-0000-00000000000a'),
  null, 'nummer bij een nieuwe klant');

create or replace function pg_temp.login_als(p_user uuid)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

select pg_temp.login_als('00000000-0000-0000-0000-0000000020a1');
select is((select first_name from public.customers where card_number = (select card_number from nr)
  and merchant_id = '20000000-0000-0000-0000-00000000000a'), 'Anna', 'de kassa vindt de klant');
select throws_ok($$update public.customers set card_number = '123456' where id = '20100000-0000-0000-0000-000000000001'$$,
  '42501', null, 'de kassa kan het nummer niet wijzigen');
select is((public.award_stamps('20100000-0000-0000-0000-000000000001', 1) ->> 'stamp_balance')::int, 1,
  'stempel zonder aanvraag van de klant');
reset role;

select pg_temp.login_als('00000000-0000-0000-0000-0000000020b1');
select is((select count(*)::int from public.customers where merchant_id = '20000000-0000-0000-0000-00000000000a'),
  0, 'een andere zaak ziet de klant niet');
reset role;

select * from finish();
rollback;
