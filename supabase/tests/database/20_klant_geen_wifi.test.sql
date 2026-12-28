-- Test: de kassa geeft een stempel aan een klant zonder wifi, met vermelding in het logboek.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000020a1', 'eigenaar-20a@test.be'),
  ('00000000-0000-0000-0000-0000000020b1', 'eigenaar-20b@test.be'),
  ('00000000-0000-0000-0000-0000000020c1', 'klant-20@test.be'),
  ('00000000-0000-0000-0000-0000000020f1', 'beheer-20@test.be');
insert into public.platform_admins (user_id) values ('00000000-0000-0000-0000-0000000020f1');
insert into public.merchants (id, slug, name, max_visits_per_day) values
  ('20000000-0000-0000-0000-00000000000a', 'wifi-slager', 'Wifislager', 2),
  ('20000000-0000-0000-0000-00000000000b', 'wifi-ander', 'Andere zaak', 20);
insert into public.merchant_members (merchant_id, user_id) values
  ('20000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000020a1'),
  ('20000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000020b1');
insert into public.customers (id, merchant_id, first_name, auth_user_id) values
  ('20000000-0000-0000-0000-0000000000c1', '20000000-0000-0000-0000-00000000000a', 'Sofie', '00000000-0000-0000-0000-0000000020c1'),
  ('20000000-0000-0000-0000-0000000000c2', '20000000-0000-0000-0000-00000000000b', 'Jan', null);

create or replace function pg_temp.login_als(p_user uuid, p_aal text default 'aal1')
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

select pg_temp.login_als('00000000-0000-0000-0000-0000000020a1');
select is(public.award_stamps('20000000-0000-0000-0000-0000000000c1', 2, p_no_wifi => true) ->> 'stamp_balance', '2', 'kassa geeft stempels zonder aanvraag');
select is((select detail from public.activity_log('20000000-0000-0000-0000-00000000000a')), 'klant geen wifi', 'vermelding in het logboek');
select is(public.award_stamps('20000000-0000-0000-0000-0000000000c1', 1) ->> 'stamp_balance', '3', 'zonder vermelding werkt zoals vroeger');
select is((select count(*)::int from public.activity_log('20000000-0000-0000-0000-00000000000a') where detail = 'klant geen wifi'), 1, 'enkel bij het eerste bezoek');
select throws_ok($$select public.award_stamps('20000000-0000-0000-0000-0000000000c1', 1, p_no_wifi => true)$$, 'P0001', null, 'daglimiet blijft gelden');

select pg_temp.login_als('00000000-0000-0000-0000-0000000020b1');
select throws_ok($$select public.award_stamps('20000000-0000-0000-0000-0000000000c1', 1, p_no_wifi => true)$$, 'P0002', null, 'andere zaak kan dit niet');
select pg_temp.login_als('00000000-0000-0000-0000-0000000020c1');
select throws_ok($$select public.award_stamps('20000000-0000-0000-0000-0000000000c1', 1, p_no_wifi => true)$$, 'P0002', null, 'klant geeft zichzelf geen stempel');

select * from finish();
rollback;
