-- =====================================================================
-- Testdata voor LOKAAL gebruik (supabase db reset).
-- Komt nooit in de echte omgeving terecht.
--
-- Logins (enkel lokaal!):
--   Platformbeheerder : beheerder@demo.test  /  Demo-wachtwoord1
--   Rune The Baker   : bakker@demo.test   /  Demo-wachtwoord1
-- =====================================================================

-- ---------------------------------------------------------------------
-- Logins
-- ---------------------------------------------------------------------
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
) values
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
   'beheerder@demo.test', extensions.crypt('Demo-wachtwoord1', extensions.gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{"name":"Platformbeheerder"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated',
   'bakker@demo.test', extensions.crypt('Demo-wachtwoord1', extensions.gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{"name":"Rune The Baker"}', now(), now(), '', '', '', '');

insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id::text, u.id,
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       'email', now(), now(), now()
from auth.users u
where u.id in ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002');

insert into public.platform_admins (user_id) values ('a0000000-0000-4000-8000-000000000001');

-- ---------------------------------------------------------------------
-- Demozaak: Rune The Baker (fictief)
-- Zuurdesembrood in 5 smaken. Stempelkaart van 10, welkomststempel 1,
-- 1 stempel per brood, 10 stempels = 1 gratis brood naar keuze.
-- ---------------------------------------------------------------------
insert into public.merchants (
  id, slug, name, loyalty_mode, stamp_goal, welcome_stamps, staff_mode, branding, is_demo
) values (
  'b0000000-0000-4000-8000-000000000001', 'rune-the-baker', 'Rune The Baker', 'stamps', 10, 1, false,
  jsonb_build_object(
    'primary_color',    '#1B2F5E',   -- donkerblauw: logo, knoppen, stempels
    'highlight_color',  '#B8894F',   -- goudbruin accent
    'accent_color',     '#F7F1E6',   -- crème achtergrond klantenpagina
    'background_color', '#FFFFFF',
    'tagline',          'Zuurdesembrood, elke dag vers',
    'logo_text',        jsonb_build_object('title', 'Rune The Baker', 'subtitle', 'zuurdesembrood', 'illustration', 'sourdough'),
    'wallet_logo_url',  'https://digitale-klantenkaarten.pages.dev/wallet/rune-the-baker-logo.png',
    'products',         jsonb_build_array('Klassiek wit', 'Volkoren', 'Rogge', 'Noten en rozijnen', 'Spelt')
  ),
  true
);

insert into public.merchant_members (merchant_id, user_id, role)
values ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'owner');

insert into public.rewards (merchant_id, kind, threshold, title, description) values
  ('b0000000-0000-4000-8000-000000000001', 'stamps', 10, '1 gratis zuurdesembrood naar keuze',
   'Bij 10 stempels krijgt u een brood naar keuze. Uw kaart begint daarna opnieuw; extra stempels tellen mee.');

-- Een handvol verzonnen klanten (de volledige demoset van ±40 klanten volgt in stap 6)
insert into public.customers (merchant_id, first_name, last_name, email, birthday, stamp_balance, tags, last_visit_at) values
  ('b0000000-0000-4000-8000-000000000001', 'Sofie',  'Peeters',   'sofie.peeters@voorbeeld.test',  '1988-03-14', 8, '{vaste klant}', now() - interval '2 days'),
  ('b0000000-0000-4000-8000-000000000001', 'Jonas',  'Claes',     'jonas.claes@voorbeeld.test',    '1975-12-29', 3, '{}',            now() - interval '9 days'),
  ('b0000000-0000-4000-8000-000000000001', 'Lotte',  'Wouters',   'lotte.wouters@voorbeeld.test',  '1995-07-02', 1, '{nieuw}',       now() - interval '1 day'),
  ('b0000000-0000-4000-8000-000000000001', 'Marc',   'Janssens',  null,                            null,         5, '{}',            now() - interval '34 days'),
  ('b0000000-0000-4000-8000-000000000001', 'Elise',  'Maes',      'elise.maes@voorbeeld.test',     '2001-12-21', 9, '{vaste klant}', now() - interval '5 days');
