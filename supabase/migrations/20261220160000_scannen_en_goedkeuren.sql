-- =====================================================================
-- Stap 2: scannen en goedkeuren
--   * klant registreert zich op de klantenpagina (anonieme sessie op de gsm)
--   * klant vraagt een stempel aan, de kassa ziet het verzoek live
--   * handelaar keurt goed met een aantal (broden), of weigert
--   * volle kaart = tegoed (bv. 1 gratis brood), overschot loopt door
--   * tegoed inwisselen aan de kassa
--
-- Saldo's wijzigen enkel via de functies hieronder (zie 0005).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Rechten voor de service-rol expliciet maken.
-- In het online project staat "automatische API-toegang voor nieuwe
-- tabellen" uit; dan krijgt ook de service-rol niets vanzelf.
-- ---------------------------------------------------------------------
grant usage on schema public to service_role;
grant all on public.platform_admins, public.merchants, public.merchant_members, public.staff,
  public.customers, public.rewards, public.visits, public.adjustments to service_role;

-- ---------------------------------------------------------------------
-- Uitbreidingen bestaande tabellen
-- ---------------------------------------------------------------------
alter table public.merchants
  add column max_visits_per_day integer not null default 1 check (max_visits_per_day between 1 and 20),
  add column near_reward_threshold integer not null default 2 check (near_reward_threshold between 0 and 10);
comment on column public.merchants.max_visits_per_day is 'Maximaal aantal goedgekeurde aankopen per klant per dag (Belgische tijd).';

alter table public.customers
  add column auth_user_id uuid references auth.users (id) on delete set null,
  add column reward_credits integer not null default 0 check (reward_credits >= 0),
  add column privacy_accepted_at timestamptz;
create unique index customers_auth_user_merchant_idx on public.customers (merchant_id, auth_user_id)
  where auth_user_id is not null;
comment on column public.customers.auth_user_id is 'De (anonieme) login van de gsm van de klant.';
comment on column public.customers.reward_credits is 'Verdiende beloningen die nog niet ingewisseld zijn (tegoed).';

alter table public.visits
  add column rewards_earned integer not null default 0 check (rewards_earned >= 0);

-- ---------------------------------------------------------------------
-- Aanvragen vanaf de klantenpagina (de live wachtrij aan de kassa)
-- ---------------------------------------------------------------------
create type public.request_status as enum ('pending', 'approved', 'rejected');

create table public.scan_requests (
  id             uuid primary key default gen_random_uuid(),
  merchant_id    uuid not null references public.merchants (id) on delete cascade,
  customer_id    uuid not null references public.customers (id) on delete cascade,
  status         public.request_status not null default 'pending',
  stamps_awarded integer not null default 0 check (stamps_awarded >= 0),
  rewards_earned integer not null default 0 check (rewards_earned >= 0),
  visit_id       uuid references public.visits (id) on delete set null,
  decided_by     uuid references auth.users (id) on delete set null,
  decided_at     timestamptz,
  created_at     timestamptz not null default now()
);
create index scan_requests_queue_idx on public.scan_requests (merchant_id, status, created_at desc);
create index scan_requests_customer_idx on public.scan_requests (customer_id, created_at desc);
comment on table public.scan_requests is 'Een aanvraag vervalt na 10 minuten zonder beslissing.';

-- Volledige rij in realtime-berichten (nodig voor filters op merchant_id)
alter table public.scan_requests replica identity full;

-- ---------------------------------------------------------------------
-- Ingewisselde beloningen
-- ---------------------------------------------------------------------
create table public.redemptions (
  id          uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  reward_id   uuid references public.rewards (id) on delete set null,
  reward_title text not null,
  staff_id    uuid references public.staff (id) on delete set null,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index redemptions_merchant_idx on public.redemptions (merchant_id, created_at desc);

-- ---------------------------------------------------------------------
-- Consistentie: klant hoort bij dezelfde handelaar
-- ---------------------------------------------------------------------
create or replace function private.check_customer_same_merchant()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.customers c
                 where c.id = new.customer_id and c.merchant_id = new.merchant_id) then
    raise exception 'Klant hoort niet bij deze handelaar';
  end if;
  return new;
end;
$$;

create trigger scan_requests_same_merchant before insert or update on public.scan_requests
  for each row execute function private.check_customer_same_merchant();
create trigger redemptions_same_merchant before insert or update on public.redemptions
  for each row execute function private.check_same_merchant();

-- ---------------------------------------------------------------------
-- Rechten en RLS voor de nieuwe tabellen
-- ---------------------------------------------------------------------
revoke all on public.scan_requests, public.redemptions from anon, authenticated;
grant all on public.scan_requests, public.redemptions to service_role;
grant select on public.scan_requests, public.redemptions to authenticated;

alter table public.scan_requests enable row level security;
alter table public.redemptions enable row level security;

create policy "aanvragen van eigen zaak lezen" on public.scan_requests
  for select to authenticated
  using ((select private.can_access_merchant(merchant_id)));

-- De klant ziet enkel zijn eigen aanvragen (zo krijgt zijn gsm de goedkeuring live binnen)
create or replace function private.my_customer_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id from public.customers c where c.auth_user_id = auth.uid() and auth.uid() is not null;
$$;
revoke all on function private.my_customer_ids() from public;
grant execute on function private.my_customer_ids() to authenticated;

create policy "klant leest eigen aanvragen" on public.scan_requests
  for select to authenticated
  using (customer_id in (select private.my_customer_ids()));

create policy "inwisselingen van eigen zaak lezen" on public.redemptions
  for select to authenticated
  using ((select private.can_access_merchant(merchant_id)));

-- Live updates aanzetten (bestaat enkel in Supabase, niet in een kale Postgres)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.scan_requests;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Kernregel: stempels bijschrijven.
-- Volle kaart -> tegoed +1, kaart terug naar 0, overschot loopt door.
-- Voorbeeld (doel 10): 8 + 4 = 1 tegoed en 2 stempels.
-- ---------------------------------------------------------------------
create or replace function private.add_stamps(p_customer_id uuid, p_count integer)
returns table (new_balance integer, rewards_earned integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_goal  integer;
  v_total integer;
begin
  select m.stamp_goal, c.stamp_balance + p_count
    into v_goal, v_total
    from public.customers c
    join public.merchants m on m.id = c.merchant_id
   where c.id = p_customer_id
   for update of c;

  new_balance    := v_total % v_goal;
  rewards_earned := v_total / v_goal;

  update public.customers
     set stamp_balance  = new_balance,
         reward_credits = reward_credits + rewards_earned
   where id = p_customer_id;
  return next;
end;
$$;
revoke all on function private.add_stamps(uuid, integer) from public, authenticated;

-- Hulp: de klant die bij deze gsm-sessie en zaak hoort
create or replace function private.my_customer(p_merchant_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id from public.customers c
   where c.merchant_id = p_merchant_id and c.auth_user_id = auth.uid() and auth.uid() is not null;
$$;
revoke all on function private.my_customer(uuid) from public;
grant execute on function private.my_customer(uuid) to authenticated;

-- Hulp: aantal goedgekeurde aankopen vandaag (Belgische tijd)
create or replace function private.visits_today(p_customer_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from public.visits v
   where v.customer_id = p_customer_id
     and (v.created_at at time zone 'Europe/Brussels')::date = (now() at time zone 'Europe/Brussels')::date;
$$;
revoke all on function private.visits_today(uuid) from public, authenticated;

-- =====================================================================
-- Functies voor de KLANTENPAGINA (gsm van de klant)
-- =====================================================================

-- Publieke info van een zaak (naam, huisstijl, beloning). Geen klantgegevens.
create or replace function public.public_merchant(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', m.id, 'slug', m.slug, 'name', m.name, 'branding', m.branding,
    'loyalty_mode', m.loyalty_mode, 'stamp_goal', m.stamp_goal, 'is_demo', m.is_demo,
    'reward_title', (select r.title from public.rewards r
                      where r.merchant_id = m.id and r.kind = 'stamps' and r.active
                      order by r.threshold limit 1)
  )
  from public.merchants m where m.slug = lower(p_slug);
$$;
revoke all on function public.public_merchant(text) from public;
grant execute on function public.public_merchant(text) to anon, authenticated;

-- De kaart van de klant op deze gsm (null als hij nog niet geregistreerd is)
create or replace function public.customer_card(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_merchant public.merchants;
  v_customer public.customers;
  v_pending  public.scan_requests;
begin
  select * into v_merchant from public.merchants where slug = lower(p_slug);
  if not found then raise exception 'Onbekende zaak' using errcode = 'P0002'; end if;

  select * into v_customer from public.customers
   where id = private.my_customer(v_merchant.id);
  if not found then return null; end if;

  select * into v_pending from public.scan_requests
   where customer_id = v_customer.id and status = 'pending'
     and created_at > now() - interval '10 minutes'
   order by created_at desc limit 1;

  return jsonb_build_object(
    'first_name', v_customer.first_name,
    'stamp_balance', v_customer.stamp_balance,
    'stamp_goal', v_merchant.stamp_goal,
    'reward_credits', v_customer.reward_credits,
    'near_reward', v_merchant.near_reward_threshold > 0
                   and v_merchant.stamp_goal - v_customer.stamp_balance between 1 and v_merchant.near_reward_threshold,
    'pending_request_id', v_pending.id,
    'recent_visits', coalesce((
      select jsonb_agg(jsonb_build_object('date', v.created_at, 'stamps', v.stamps, 'rewards_earned', v.rewards_earned)
                       order by v.created_at desc)
        from (select * from public.visits where customer_id = v_customer.id
               order by created_at desc limit 5) v), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.customer_card(text) from public;
grant execute on function public.customer_card(text) to authenticated;

-- Registreren op de klantenpagina. Krijgt meteen de welkomststempel(s).
create or replace function public.customer_register(
  p_slug text,
  p_first_name text,
  p_email text default null,
  p_birthday date default null,
  p_accept_privacy boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_merchant public.merchants;
  v_customer_id uuid;
  v_email text := nullif(lower(trim(p_email)), '');
begin
  if auth.uid() is null then raise exception 'Geen sessie' using errcode = '42501'; end if;
  if not coalesce(p_accept_privacy, false) then
    raise exception 'Privacyverklaring niet aanvaard' using errcode = '22023';
  end if;
  if char_length(trim(coalesce(p_first_name, ''))) = 0 then
    raise exception 'Voornaam ontbreekt' using errcode = '22023';
  end if;
  if v_email is not null and v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'Ongeldig e-mailadres' using errcode = '22023';
  end if;
  if p_birthday is not null and (p_birthday > current_date or p_birthday < date '1900-01-01') then
    raise exception 'Ongeldige verjaardag' using errcode = '22023';
  end if;

  select * into v_merchant from public.merchants where slug = lower(p_slug);
  if not found then raise exception 'Onbekende zaak' using errcode = 'P0002'; end if;

  -- Al geregistreerd op deze gsm? Dan gewoon de bestaande kaart.
  v_customer_id := private.my_customer(v_merchant.id);
  if v_customer_id is not null then
    return public.customer_card(p_slug);
  end if;

  if v_email is not null and exists (
       select 1 from public.customers where merchant_id = v_merchant.id and email = v_email::extensions.citext) then
    raise exception 'Dit e-mailadres heeft al een kaart bij deze zaak' using errcode = '23505';
  end if;

  insert into public.customers (merchant_id, auth_user_id, first_name, email, birthday, privacy_accepted_at)
  values (v_merchant.id, auth.uid(), trim(p_first_name), v_email, p_birthday, now())
  returning id into v_customer_id;

  if v_merchant.welcome_stamps > 0 then
    insert into public.adjustments (merchant_id, customer_id, kind, delta, old_balance, new_balance, reason, created_by)
    values (v_merchant.id, v_customer_id, 'stamps', v_merchant.welcome_stamps, 0,
            v_merchant.welcome_stamps, 'Welkomststempel', auth.uid());
    perform private.add_stamps(v_customer_id, v_merchant.welcome_stamps);
  end if;

  return public.customer_card(p_slug);
end;
$$;
revoke all on function public.customer_register(text, text, text, date, boolean) from public;
grant execute on function public.customer_register(text, text, text, date, boolean) to authenticated;

-- Stempel aanvragen (de klant staat aan de kassa)
create or replace function public.request_stamp(p_slug text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_merchant_id uuid;
  v_customer_id uuid;
  v_request_id uuid;
begin
  select id into v_merchant_id from public.merchants where slug = lower(p_slug);
  if not found then raise exception 'Onbekende zaak' using errcode = 'P0002'; end if;

  v_customer_id := private.my_customer(v_merchant_id);
  if v_customer_id is null then raise exception 'Nog niet geregistreerd' using errcode = '42501'; end if;

  -- Er staat al een aanvraag open: die gebruiken we opnieuw (geen dubbele meldingen).
  select id into v_request_id from public.scan_requests
   where customer_id = v_customer_id and status = 'pending'
     and created_at > now() - interval '10 minutes'
   order by created_at desc limit 1;
  if v_request_id is not null then return v_request_id; end if;

  insert into public.scan_requests (merchant_id, customer_id)
  values (v_merchant_id, v_customer_id)
  returning id into v_request_id;
  return v_request_id;
end;
$$;
revoke all on function public.request_stamp(text) from public;
grant execute on function public.request_stamp(text) to authenticated;

-- =====================================================================
-- Functies voor de KASSA (ingelogde handelaar)
-- =====================================================================

-- Stempels toekennen aan een klant: na een aanvraag of manueel (klant zonder gsm).
create or replace function private.award_visit(p_customer_id uuid, p_count integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer public.customers;
  v_merchant public.merchants;
  v_result   record;
  v_visit_id uuid;
begin
  select * into v_customer from public.customers where id = p_customer_id;
  if not found then raise exception 'Onbekende klant' using errcode = 'P0002'; end if;
  if not private.can_access_merchant(v_customer.merchant_id) then
    raise exception 'Geen toegang' using errcode = '42501';
  end if;
  select * into v_merchant from public.merchants where id = v_customer.merchant_id;

  if p_count is null or p_count < 1 or p_count > 20 then
    raise exception 'Aantal moet tussen 1 en 20 liggen' using errcode = '22023';
  end if;
  if private.visits_today(p_customer_id) >= v_merchant.max_visits_per_day then
    raise exception 'Deze klant kreeg vandaag al stempels' using errcode = 'P0001', hint = 'daily_limit';
  end if;

  select * into v_result from private.add_stamps(p_customer_id, p_count);

  insert into public.visits (merchant_id, customer_id, stamps, rewards_earned, created_by)
  values (v_customer.merchant_id, p_customer_id, p_count, v_result.rewards_earned, auth.uid())
  returning id into v_visit_id;

  update public.customers set last_visit_at = now() where id = p_customer_id;

  return jsonb_build_object(
    'visit_id', v_visit_id,
    'stamps_added', p_count,
    'stamp_balance', v_result.new_balance,
    'rewards_earned', v_result.rewards_earned,
    'reward_credits', (select reward_credits from public.customers where id = p_customer_id)
  );
end;
$$;
revoke all on function private.award_visit(uuid, integer) from public, authenticated;

create or replace function public.approve_request(p_request_id uuid, p_count integer default 1)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.scan_requests;
  v_result  jsonb;
begin
  select * into v_request from public.scan_requests where id = p_request_id for update;
  if not found or not private.can_access_merchant(v_request.merchant_id) then
    raise exception 'Onbekende aanvraag' using errcode = 'P0002';
  end if;
  if v_request.status <> 'pending' then
    raise exception 'Deze aanvraag is al behandeld' using errcode = 'P0001', hint = 'already_decided';
  end if;
  if v_request.created_at <= now() - interval '10 minutes' then
    raise exception 'Deze aanvraag is verlopen' using errcode = 'P0001', hint = 'expired';
  end if;

  v_result := private.award_visit(v_request.customer_id, p_count);

  update public.scan_requests
     set status = 'approved', stamps_awarded = p_count,
         rewards_earned = (v_result ->> 'rewards_earned')::int,
         visit_id = (v_result ->> 'visit_id')::uuid,
         decided_by = auth.uid(), decided_at = now()
   where id = p_request_id;
  return v_result;
end;
$$;
revoke all on function public.approve_request(uuid, integer) from public;
grant execute on function public.approve_request(uuid, integer) to authenticated;

create or replace function public.reject_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.scan_requests;
begin
  select * into v_request from public.scan_requests where id = p_request_id for update;
  if not found or not private.can_access_merchant(v_request.merchant_id) then
    raise exception 'Onbekende aanvraag' using errcode = 'P0002';
  end if;
  if v_request.status <> 'pending' then
    raise exception 'Deze aanvraag is al behandeld' using errcode = 'P0001', hint = 'already_decided';
  end if;
  update public.scan_requests
     set status = 'rejected', decided_by = auth.uid(), decided_at = now()
   where id = p_request_id;
end;
$$;
revoke all on function public.reject_request(uuid) from public;
grant execute on function public.reject_request(uuid) to authenticated;

-- Manueel stempels geven (klant zonder gsm, opgezocht in de kassa)
create or replace function public.award_stamps(p_customer_id uuid, p_count integer default 1)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return private.award_visit(p_customer_id, p_count);
end;
$$;
revoke all on function public.award_stamps(uuid, integer) from public;
grant execute on function public.award_stamps(uuid, integer) to authenticated;

-- Tegoed inwisselen (bv. het gratis brood meegeven)
create or replace function public.redeem_reward(p_customer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer public.customers;
  v_reward   public.rewards;
begin
  select * into v_customer from public.customers where id = p_customer_id for update;
  if not found or not private.can_access_merchant(v_customer.merchant_id) then
    raise exception 'Onbekende klant' using errcode = 'P0002';
  end if;
  if v_customer.reward_credits < 1 then
    raise exception 'Deze klant heeft geen beloning tegoed' using errcode = 'P0001', hint = 'no_credit';
  end if;

  select * into v_reward from public.rewards
   where merchant_id = v_customer.merchant_id and kind = 'stamps' and active
   order by threshold limit 1;

  update public.customers set reward_credits = reward_credits - 1 where id = p_customer_id;
  insert into public.redemptions (merchant_id, customer_id, reward_id, reward_title, created_by)
  values (v_customer.merchant_id, p_customer_id, v_reward.id, coalesce(v_reward.title, 'Beloning'), auth.uid());

  return jsonb_build_object('reward_title', coalesce(v_reward.title, 'Beloning'),
                            'reward_credits', v_customer.reward_credits - 1);
end;
$$;
revoke all on function public.redeem_reward(uuid) from public;
grant execute on function public.redeem_reward(uuid) to authenticated;

-- Stap-1-functies: ook expliciet voor de service-rol
grant execute on function public.my_merchants(), public.am_i_platform_admin() to service_role;
