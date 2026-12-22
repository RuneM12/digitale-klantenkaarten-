-- Test: elke stempelaanvraag krijgt een kort volgnummer dat de klant en de kassa allebei zien.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000008c1', null),
  ('00000000-0000-0000-0000-0000000008c2', null);
insert into public.merchants (id, slug, name, stamp_goal, welcome_stamps) values
  ('80000000-0000-0000-0000-00000000000a', 'nummer-bakker', 'Nummerbakker', 10, 0),
  ('80000000-0000-0000-0000-00000000000b', 'nummer-slager', 'Nummerslager', 10, 0);

create or replace function pg_temp.login_als(p_user uuid)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

select pg_temp.login_als('00000000-0000-0000-0000-0000000008c1');
select public.customer_register('nummer-bakker', 'Sofie', null, '1990-05-01', true);
select public.request_stamp('nummer-bakker');
select is((public.customer_card('nummer-bakker') ->> 'pending_number')::int, 1, 'eerste aanvraag van de dag krijgt nummer 1');
select public.request_stamp('nummer-bakker');
select is((public.customer_card('nummer-bakker') ->> 'pending_number')::int, 1, 'opnieuw aanvragen houdt hetzelfde nummer');
reset role;

select pg_temp.login_als('00000000-0000-0000-0000-0000000008c2');
select public.customer_register('nummer-bakker', 'Sofie', null, '1988-02-02', true);
select public.request_stamp('nummer-bakker');
select is((public.customer_card('nummer-bakker') ->> 'pending_number')::int, 2,
  'tweede klant met dezelfde naam krijgt een ander nummer');
reset role;

-- Een andere zaak telt apart
insert into public.customers (id, merchant_id, first_name) values
  ('80000000-0000-0000-0000-0000000000c3', '80000000-0000-0000-0000-00000000000b', 'Jonas');
insert into public.scan_requests (merchant_id, customer_id) values
  ('80000000-0000-0000-0000-00000000000b', '80000000-0000-0000-0000-0000000000c3');
select is((select number::int from public.scan_requests where customer_id = '80000000-0000-0000-0000-0000000000c3'), 1,
  'elke zaak heeft eigen nummers');

-- Na 99 opnieuw van voren af, zonder een nummer te geven dat nog open staat
update public.scan_requests set number = 99 where customer_id = '80000000-0000-0000-0000-0000000000c3';
insert into public.customers (id, merchant_id, first_name) values
  ('80000000-0000-0000-0000-0000000000c4', '80000000-0000-0000-0000-00000000000b', 'Lien'),
  ('80000000-0000-0000-0000-0000000000c5', '80000000-0000-0000-0000-00000000000b', 'Tom');
update public.scan_requests set status = 'approved' where customer_id = '80000000-0000-0000-0000-0000000000c3';
insert into public.scan_requests (merchant_id, customer_id, status, created_at) values
  ('80000000-0000-0000-0000-00000000000b', '80000000-0000-0000-0000-0000000000c4', 'pending', now() - interval '1 minute');
update public.scan_requests set number = 1 where customer_id = '80000000-0000-0000-0000-0000000000c4';
update public.scan_requests set created_at = now() - interval '30 seconds', number = 99
 where customer_id = '80000000-0000-0000-0000-0000000000c3';
insert into public.scan_requests (merchant_id, customer_id) values
  ('80000000-0000-0000-0000-00000000000b', '80000000-0000-0000-0000-0000000000c5');
select is((select number::int from public.scan_requests where customer_id = '80000000-0000-0000-0000-0000000000c5'), 2,
  'na 99 begint het opnieuw en wordt een nog open nummer overgeslagen');

-- Kassa ziet het nummer, klant kan het niet zelf kiezen
select ok((select number from public.scan_requests where customer_id = '80000000-0000-0000-0000-0000000000c5') is not null,
  'nummer staat bij de aanvraag (voor de kassa)');
insert into public.scan_requests (merchant_id, customer_id, number) values
  ('80000000-0000-0000-0000-00000000000b', '80000000-0000-0000-0000-0000000000c3', 50);
select isnt((select number::int from public.scan_requests where customer_id = '80000000-0000-0000-0000-0000000000c3'
              order by created_at desc, number limit 1), 50, 'een meegegeven nummer wordt overschreven');

select * from finish();
rollback;
