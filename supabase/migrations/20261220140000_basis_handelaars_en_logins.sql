-- =====================================================================
-- Stap 1: basis van het platform
--   * handelaars (merchants) met hun instellingen
--   * wie mag inloggen voor welke handelaar (merchant_members)
--   * platformbeheerders (platform_admins)
--   * medewerkers met pincode (staff, enkel gebruikt als staff_mode aan staat)
--   * klanten, beloningen, bezoeken en correcties (basis voor stap 2 en 3)
--   * Row Level Security: elke handelaar ziet enkel zijn eigen rijen
--
-- Zie docs/decisions/0002-afscherming-per-handelaar.md voor de uitleg.
-- =====================================================================

create extension if not exists citext with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- Hulpfuncties staan in een apart schema dat niet via de API bereikbaar is.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------
create type public.loyalty_mode as enum ('stamps', 'points', 'both');
create type public.member_role as enum ('owner');
create type public.balance_kind as enum ('stamps', 'points');

-- ---------------------------------------------------------------------
-- updated_at automatisch bijhouden
-- ---------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Platformbeheerders (Home by Five)
-- ---------------------------------------------------------------------
create table public.platform_admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
comment on table public.platform_admins is
  'Accounts met toegang tot alle handelaars (beheer en support). Enkel toe te voegen via SQL of de service-rol.';

-- ---------------------------------------------------------------------
-- Handelaars
-- ---------------------------------------------------------------------
create table public.merchants (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null unique
                   check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 40),
  name             text not null check (char_length(name) between 2 and 80),
  loyalty_mode     public.loyalty_mode not null default 'stamps',
  stamp_goal       integer not null default 10 check (stamp_goal between 1 and 50),
  stamp_min_amount numeric(10, 2) check (stamp_min_amount is null or stamp_min_amount >= 0),
  points_per_euro  numeric(6, 2) not null default 1 check (points_per_euro > 0),
  welcome_stamps   integer not null default 0 check (welcome_stamps between 0 and 10),
  staff_mode       boolean not null default false,
  branding         jsonb not null default '{}'::jsonb check (jsonb_typeof(branding) = 'object'),
  is_demo          boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
comment on column public.merchants.slug is 'Deel van de link, bv. /s/bakkerij-moriau';
comment on column public.merchants.branding is 'Huisstijl: {"primary_color": "#...", "logo_url": "...", "tagline": "..."}';
comment on column public.merchants.is_demo is 'Demozaak om te pitchen; nooit echte klantgegevens.';

create trigger merchants_updated_at before update on public.merchants
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------
-- Wie mag inloggen voor welke handelaar
-- ---------------------------------------------------------------------
create table public.merchant_members (
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        public.member_role not null default 'owner',
  created_at  timestamptz not null default now(),
  primary key (merchant_id, user_id)
);
create index merchant_members_user_idx on public.merchant_members (user_id);

-- ---------------------------------------------------------------------
-- Medewerkers (optie). De pincode wordt enkel als hash bewaard en
-- nooit naar de browser gestuurd; controle gebeurt in een serverfunctie.
-- ---------------------------------------------------------------------
create table public.staff (
  id              uuid primary key default gen_random_uuid(),
  merchant_id     uuid not null references public.merchants (id) on delete cascade,
  display_name    text not null check (char_length(display_name) between 1 and 40),
  pin_hash        text,
  active          boolean not null default true,
  failed_attempts integer not null default 0,
  locked_until    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (merchant_id, display_name)
);
create index staff_merchant_idx on public.staff (merchant_id);
create trigger staff_updated_at before update on public.staff
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------
-- Klanten (CRM)
-- ---------------------------------------------------------------------
create table public.customers (
  id             uuid primary key default gen_random_uuid(),
  merchant_id    uuid not null references public.merchants (id) on delete cascade,
  first_name     text not null check (char_length(first_name) between 1 and 60),
  last_name      text check (last_name is null or char_length(last_name) <= 60),
  email          extensions.citext,
  phone          text check (phone is null or phone ~ '^\+?[0-9 ]{6,20}$'),
  birthday       date,
  stamp_balance  integer not null default 0 check (stamp_balance >= 0),
  points_balance integer not null default 0 check (points_balance >= 0),
  notes          text check (notes is null or char_length(notes) <= 2000),
  tags           text[] not null default '{}',
  last_visit_at  timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (merchant_id, email)
);
create index customers_merchant_idx on public.customers (merchant_id);
create trigger customers_updated_at before update on public.customers
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------
-- Beloningen (één tabel voor stempels en punten)
-- ---------------------------------------------------------------------
create table public.rewards (
  id          uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  kind        public.balance_kind not null,
  threshold   integer not null check (threshold > 0),
  title       text not null check (char_length(title) between 2 and 80),
  description text,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index rewards_merchant_idx on public.rewards (merchant_id);
create trigger rewards_updated_at before update on public.rewards
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------
-- Bezoeken en correcties: alleen-lezen voor de app.
-- Schrijven gebeurt enkel via serverfuncties (vanaf stap 2).
-- ---------------------------------------------------------------------
create table public.visits (
  id          uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  staff_id    uuid references public.staff (id) on delete set null,
  stamps      integer not null default 0 check (stamps >= 0),
  points      integer not null default 0 check (points >= 0),
  amount      numeric(10, 2) check (amount is null or amount >= 0),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index visits_merchant_idx on public.visits (merchant_id, created_at desc);
create index visits_customer_idx on public.visits (customer_id, created_at desc);

create table public.adjustments (
  id          uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  staff_id    uuid references public.staff (id) on delete set null,
  kind        public.balance_kind not null,
  delta       integer not null check (delta <> 0),
  old_balance integer not null,
  new_balance integer not null check (new_balance >= 0),
  reason      text not null check (char_length(trim(reason)) >= 3),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  check (new_balance = old_balance + delta)
);
create index adjustments_merchant_idx on public.adjustments (merchant_id, created_at desc);

-- ---------------------------------------------------------------------
-- Consistentie: een rij die naar een klant of medewerker verwijst,
-- moet bij dezelfde handelaar horen.
-- ---------------------------------------------------------------------
create or replace function private.check_same_merchant()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.customers c
                 where c.id = new.customer_id and c.merchant_id = new.merchant_id) then
    raise exception 'Klant hoort niet bij deze handelaar';
  end if;
  if new.staff_id is not null and not exists (
       select 1 from public.staff s
       where s.id = new.staff_id and s.merchant_id = new.merchant_id) then
    raise exception 'Medewerker hoort niet bij deze handelaar';
  end if;
  return new;
end;
$$;

create trigger visits_same_merchant before insert or update on public.visits
  for each row execute function private.check_same_merchant();
create trigger adjustments_same_merchant before insert or update on public.adjustments
  for each row execute function private.check_same_merchant();

-- ---------------------------------------------------------------------
-- Hulpfuncties voor de beveiligingsregels
-- ---------------------------------------------------------------------

-- Platformbeheerder, en enkel na tweestapsverificatie (aal2).
create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.platform_admins a where a.user_id = auth.uid())
     and coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2';
$$;

-- Lid (eigenaar) van deze handelaar.
create or replace function private.is_merchant_member(p_merchant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.merchant_members m
    where m.merchant_id = p_merchant_id and m.user_id = auth.uid()
  );
$$;

create or replace function private.can_access_merchant(p_merchant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_merchant_member(p_merchant_id) or private.is_platform_admin();
$$;

revoke all on function private.is_platform_admin() from public;
revoke all on function private.is_merchant_member(uuid) from public;
revoke all on function private.can_access_merchant(uuid) from public;
grant execute on function private.is_platform_admin() to authenticated, service_role;
grant execute on function private.is_merchant_member(uuid) to authenticated, service_role;
grant execute on function private.can_access_merchant(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Rechten: eerst alles dicht, dan gericht openzetten.
-- anon (niet ingelogd) krijgt in stap 1 niets.
-- ---------------------------------------------------------------------
revoke all on public.platform_admins, public.merchants, public.merchant_members,
  public.staff, public.customers, public.rewards, public.visits, public.adjustments
  from anon, authenticated;

grant select on public.platform_admins to authenticated;
grant select, insert, delete on public.merchants to authenticated;
-- slug en is_demo enkel via de serverfunctie van de beheerder (de QR-link mag niet zomaar wijzigen)
grant update (name, loyalty_mode, stamp_goal, stamp_min_amount, points_per_euro, welcome_stamps,
              staff_mode, branding) on public.merchants to authenticated;
grant select, insert, delete on public.merchant_members to authenticated;
-- staff: pin_hash en blokkering nooit leesbaar of schrijfbaar vanuit de browser
grant select (id, merchant_id, display_name, active, created_at, updated_at) on public.staff to authenticated;
grant insert (merchant_id, display_name, active) on public.staff to authenticated;
grant update (display_name, active) on public.staff to authenticated;
grant delete on public.staff to authenticated;
-- klanten: saldo's niet rechtstreeks aanpasbaar (enkel via serverfuncties)
grant select, delete on public.customers to authenticated;
grant insert (merchant_id, first_name, last_name, email, phone, birthday, notes, tags)
  on public.customers to authenticated;
grant update (first_name, last_name, email, phone, birthday, notes, tags)
  on public.customers to authenticated;
grant select, insert, update, delete on public.rewards to authenticated;
grant select on public.visits, public.adjustments to authenticated;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.platform_admins  enable row level security;
alter table public.merchants        enable row level security;
alter table public.merchant_members enable row level security;
alter table public.staff            enable row level security;
alter table public.customers        enable row level security;
alter table public.rewards          enable row level security;
alter table public.visits           enable row level security;
alter table public.adjustments      enable row level security;

-- platform_admins: je ziet enkel je eigen rij (zo weet de app of je beheerder bent)
create policy "eigen beheerdersrij lezen" on public.platform_admins
  for select to authenticated
  using (user_id = (select auth.uid()));

-- merchants
create policy "handelaar lezen" on public.merchants
  for select to authenticated
  using ((select private.can_access_merchant(id)));
create policy "eigenaar of beheerder wijzigt handelaar" on public.merchants
  for update to authenticated
  using ((select private.can_access_merchant(id)))
  with check ((select private.can_access_merchant(id)));
create policy "beheerder maakt handelaar aan" on public.merchants
  for insert to authenticated
  with check ((select private.is_platform_admin()));
create policy "beheerder verwijdert handelaar" on public.merchants
  for delete to authenticated
  using ((select private.is_platform_admin()));

-- merchant_members
create policy "eigen lidmaatschap of beheerder lezen" on public.merchant_members
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_platform_admin()));
create policy "beheerder koppelt logins" on public.merchant_members
  for insert to authenticated
  with check ((select private.is_platform_admin()));
create policy "beheerder ontkoppelt logins" on public.merchant_members
  for delete to authenticated
  using ((select private.is_platform_admin()));

-- staff, customers, rewards: alles binnen de eigen handelaar
create policy "medewerkers van eigen zaak" on public.staff
  for all to authenticated
  using ((select private.can_access_merchant(merchant_id)))
  with check ((select private.can_access_merchant(merchant_id)));

create policy "klanten van eigen zaak" on public.customers
  for all to authenticated
  using ((select private.can_access_merchant(merchant_id)))
  with check ((select private.can_access_merchant(merchant_id)));

create policy "beloningen van eigen zaak" on public.rewards
  for all to authenticated
  using ((select private.can_access_merchant(merchant_id)))
  with check ((select private.can_access_merchant(merchant_id)));

-- visits, adjustments: enkel lezen
create policy "bezoeken van eigen zaak lezen" on public.visits
  for select to authenticated
  using ((select private.can_access_merchant(merchant_id)));
create policy "correcties van eigen zaak lezen" on public.adjustments
  for select to authenticated
  using ((select private.can_access_merchant(merchant_id)));

-- ---------------------------------------------------------------------
-- Kleine API voor de app: "voor welke zaken mag ik inloggen?"
-- ---------------------------------------------------------------------
create or replace function public.my_merchants()
returns table (id uuid, slug text, name text, role public.member_role, branding jsonb, is_demo boolean)
language sql
stable
security invoker
set search_path = ''
as $$
  select m.id, m.slug, m.name, mm.role, m.branding, m.is_demo
  from public.merchant_members mm
  join public.merchants m on m.id = mm.merchant_id
  where mm.user_id = auth.uid()
  order by m.name;
$$;
revoke all on function public.my_merchants() from public, anon;
grant execute on function public.my_merchants() to authenticated;

create or replace function public.am_i_platform_admin()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'is_admin', exists (select 1 from public.platform_admins a where a.user_id = auth.uid()),
    'mfa_ok',   coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
  );
$$;
revoke all on function public.am_i_platform_admin() from public, anon;
grant execute on function public.am_i_platform_admin() to authenticated;
