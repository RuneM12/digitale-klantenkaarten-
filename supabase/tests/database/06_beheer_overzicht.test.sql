-- Test: beheeroverzicht (enkel platformbeheerder met tweestapsverificatie).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000006a1', 'eigenaar-a6@test.local'),
  ('00000000-0000-0000-0000-0000000006ad', 'beheer6@test.local');
insert into public.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000006ad');
insert into public.merchants (id, slug, name) values
  ('00000000-0000-0000-0000-00000000006a', 'zaak-zes', 'Zaak Zes');
insert into public.merchant_members (merchant_id, user_id, role) values
  ('00000000-0000-0000-0000-00000000006a', '00000000-0000-0000-0000-0000000006a1', 'owner');
insert into public.customers (merchant_id, first_name) values
  ('00000000-0000-0000-0000-00000000006a', 'Anna'),
  ('00000000-0000-0000-0000-00000000006a', 'Bert');

-- eigenaar zonder beheerrechten
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000006a1","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok('select public.admin_overview()', '42501', null, 'eigenaar zonder beheerrechten geweigerd');

-- beheerder zonder 2FA
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000006ad","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok('select public.admin_overview()', '42501', null, 'beheerder zonder 2FA geweigerd');

-- beheerder met 2FA
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000006ad","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select ok(jsonb_array_length(public.admin_overview()) >= 1, 'beheerder met 2FA ziet handelaars');
select is((select (e->>'customers')::int from jsonb_array_elements(public.admin_overview()) e where e->>'slug' = 'zaak-zes'),
  2, 'klanten geteld');
select is((select e->'members'->0->>'email' from jsonb_array_elements(public.admin_overview()) e where e->>'slug' = 'zaak-zes'),
  'eigenaar-a6@test.local', 'eigenaar zichtbaar');
select ok((select bool_and(not (e ? 'first_name')) from jsonb_array_elements(public.admin_overview()) e),
  'geen klantgegevens in het overzicht');

select * from finish();
rollback;
