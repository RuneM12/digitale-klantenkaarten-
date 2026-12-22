-- Test: Apple Wallet-instellingen blijven voor de browser onbereikbaar.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(5);

insert into public.apple_wallet_config (team_id, pass_type_id, private_key_pem, cert_pem)
values ('AB12CD34EF', 'pass.be.runemoriau.klantenkaart', 'geheim', 'cert');

set local role anon;
select throws_ok('select * from public.apple_wallet_config', '42501', null, 'anon kan de Apple-sleutels niet lezen');
select is(public.apple_wallet_ready(), true, 'anon ziet enkel of Apple Wallet klaar is');
reset role;

set local role authenticated;
select throws_ok('select * from public.apple_wallet_config', '42501', null, 'ingelogde gebruiker kan de Apple-sleutels niet lezen');
select throws_ok('select * from public.apple_registrations', '42501', null, 'registraties van iPhones zijn afgeschermd');
reset role;

update public.apple_wallet_config set cert_expires_at = now() - interval '1 day';
select is(public.apple_wallet_ready(), false, 'verlopen certificaat: knop verdwijnt');

select * from finish();
rollback;
