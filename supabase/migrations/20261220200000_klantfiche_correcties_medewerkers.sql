-- =====================================================================
-- Stap 3: klantfiche, correcties en medewerkers
--   * stempels corrigeren met een verplichte reden (komt in het logboek)
--   * logboek voor de eigenaar: wie deed wat, wanneer
--   * medewerkers met pincode (optie, standaard uit). De kassacomputer
--     blijft ingelogd op de zaak; een medewerker "meldt zich aan" met
--     naam + pincode en krijgt een kassasessie (token).
--   * als de optie aan staat, werkt niets aan de kassa zonder kassasessie,
--     en zijn logboek en medewerkersbeheer enkel voor een beheerder.
--
-- Zie docs/decisions/0007-medewerkers-met-pincode.md.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Medewerkers: beheerder (mag logboek en instellingen) of kassier
-- ---------------------------------------------------------------------
alter table public.staff
  add column is_manager boolean not null default false;
comment on column public.staff.is_manager is
  'Beheerder: ziet het logboek en beheert medewerkers als de medewerkersoptie aan staat.';

-- Wie keurde een aanvraag goed of af (medewerker), naast de login
alter table public.scan_requests
  add column decided_staff_id uuid references public.staff (id) on delete set null;

-- Kassasessies: een medewerker die zich met pincode aanmeldde.
-- Enkel de hash van het token wordt bewaard.
create table public.staff_sessions (
  token_hash  text primary key,
  staff_id    uuid not null references public.staff (id) on delete cascade,
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  user_id     uuid references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '12 hours'
);
create index staff_sessions_staff_idx on public.staff_sessions (staff_id);
alter table public.staff_sessions enable row level security;
revoke all on public.staff_sessions from anon, authenticated;
grant all on public.staff_sessions to service_role;
-- geen policies: enkel bereikbaar via de functies hieronder

-- ---------------------------------------------------------------------
-- Rechten: medewerkers en de optie zelf enkel nog via functies,
-- zodat een kassier zichzelf geen beheerder kan maken.
-- ---------------------------------------------------------------------
revoke insert, update, delete on public.staff from authenticated;
grant select (id, merchant_id, display_name, active, is_manager, created_at, updated_at)
  on public.staff to authenticated;
revoke update on public.merchants from authenticated;
grant update (name, loyalty_mode, stamp_goal, stamp_min_amount, points_per_euro, welcome_stamps, branding)
  on public.merchants to authenticated;

-- ---------------------------------------------------------------------
-- Hulpfuncties
-- ---------------------------------------------------------------------

-- Geeft de medewerker van een geldige kassasessie terug (of null).
create or replace function private.session_staff(p_merchant_id uuid, p_token text)
returns public.staff
language sql
stable
security definer
set search_path = ''
as $$
  select s.* from public.staff_sessions ss
    join public.staff s on s.id = ss.staff_id
   where p_token is not null
     and ss.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
     and ss.merchant_id = p_merchant_id
     and ss.expires_at > now()
     and s.active;
$$;
revoke all on function private.session_staff(uuid, text) from public, authenticated;

-- Medewerker die de actie doet. Staat de optie aan, dan is een geldige
-- kassasessie verplicht. Staat ze uit, dan is het null (de eigenaar zelf).
create or replace function private.acting_staff(p_merchant_id uuid, p_token text, p_manager_only boolean default false)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_mode  boolean;
  v_staff public.staff;
begin
  if not private.can_access_merchant(p_merchant_id) then
    raise exception 'Geen toegang' using errcode = '42501';
  end if;
  select staff_mode into v_mode from public.merchants where id = p_merchant_id;
  if not coalesce(v_mode, false) then
    return null;
  end if;
  v_staff := private.session_staff(p_merchant_id, p_token);
  if v_staff.id is null then
    raise exception 'Meld u eerst aan met uw naam en pincode' using errcode = '42501', hint = 'staff_required';
  end if;
  if p_manager_only and not v_staff.is_manager then
    raise exception 'Enkel een beheerder mag dit' using errcode = '42501', hint = 'manager_required';
  end if;
  return v_staff.id;
end;
$$;
revoke all on function private.acting_staff(uuid, text, boolean) from public, authenticated;

-- ---------------------------------------------------------------------
-- Stempels toekennen: nu met medewerker
-- ---------------------------------------------------------------------
drop function public.award_stamps(uuid, integer);
drop function public.approve_request(uuid, integer);
drop function public.reject_request(uuid);
drop function public.redeem_reward(uuid);
drop function private.award_visit(uuid, integer);

create or replace function private.award_visit(p_customer_id uuid, p_count integer, p_staff_id uuid)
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
  select * into v_merchant from public.merchants where id = v_customer.merchant_id;

  if p_count is null or p_count < 1 or p_count > 20 then
    raise exception 'Aantal moet tussen 1 en 20 liggen' using errcode = '22023';
  end if;
  if private.visits_today(p_customer_id) >= v_merchant.max_visits_per_day then
    raise exception 'Deze klant kreeg vandaag al stempels' using errcode = 'P0001', hint = 'daily_limit';
  end if;

  select * into v_result from private.add_stamps(p_customer_id, p_count);

  insert into public.visits (merchant_id, customer_id, staff_id, stamps, rewards_earned, created_by)
  values (v_customer.merchant_id, p_customer_id, p_staff_id, p_count, v_result.rewards_earned, auth.uid())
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
revoke all on function private.award_visit(uuid, integer, uuid) from public, authenticated;

create or replace function public.approve_request(p_request_id uuid, p_count integer default 1, p_staff_token text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.scan_requests;
  v_staff   uuid;
  v_result  jsonb;
begin
  select * into v_request from public.scan_requests where id = p_request_id for update;
  if not found or not private.can_access_merchant(v_request.merchant_id) then
    raise exception 'Onbekende aanvraag' using errcode = 'P0002';
  end if;
  v_staff := private.acting_staff(v_request.merchant_id, p_staff_token);
  if v_request.status <> 'pending' then
    raise exception 'Deze aanvraag is al behandeld' using errcode = 'P0001', hint = 'already_decided';
  end if;
  if v_request.created_at <= now() - interval '10 minutes' then
    raise exception 'Deze aanvraag is verlopen' using errcode = 'P0001', hint = 'expired';
  end if;

  v_result := private.award_visit(v_request.customer_id, p_count, v_staff);

  update public.scan_requests
     set status = 'approved', stamps_awarded = p_count,
         rewards_earned = (v_result ->> 'rewards_earned')::int,
         visit_id = (v_result ->> 'visit_id')::uuid,
         decided_by = auth.uid(), decided_staff_id = v_staff, decided_at = now()
   where id = p_request_id;
  return v_result;
end;
$$;

create or replace function public.reject_request(p_request_id uuid, p_staff_token text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.scan_requests;
  v_staff   uuid;
begin
  select * into v_request from public.scan_requests where id = p_request_id for update;
  if not found or not private.can_access_merchant(v_request.merchant_id) then
    raise exception 'Onbekende aanvraag' using errcode = 'P0002';
  end if;
  v_staff := private.acting_staff(v_request.merchant_id, p_staff_token);
  if v_request.status <> 'pending' then
    raise exception 'Deze aanvraag is al behandeld' using errcode = 'P0001', hint = 'already_decided';
  end if;
  update public.scan_requests
     set status = 'rejected', decided_by = auth.uid(), decided_staff_id = v_staff, decided_at = now()
   where id = p_request_id;
end;
$$;

create or replace function public.award_stamps(p_customer_id uuid, p_count integer default 1, p_staff_token text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_merchant_id uuid;
begin
  select merchant_id into v_merchant_id from public.customers where id = p_customer_id;
  if not found or not private.can_access_merchant(v_merchant_id) then
    raise exception 'Onbekende klant' using errcode = 'P0002';
  end if;
  return private.award_visit(p_customer_id, p_count, private.acting_staff(v_merchant_id, p_staff_token));
end;
$$;

create or replace function public.redeem_reward(p_customer_id uuid, p_staff_token text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer public.customers;
  v_reward   public.rewards;
  v_staff    uuid;
begin
  select * into v_customer from public.customers where id = p_customer_id for update;
  if not found or not private.can_access_merchant(v_customer.merchant_id) then
    raise exception 'Onbekende klant' using errcode = 'P0002';
  end if;
  v_staff := private.acting_staff(v_customer.merchant_id, p_staff_token);
  if v_customer.reward_credits < 1 then
    raise exception 'Deze klant heeft geen beloning tegoed' using errcode = 'P0001', hint = 'no_credit';
  end if;

  select * into v_reward from public.rewards
   where merchant_id = v_customer.merchant_id and kind = 'stamps' and active
   order by threshold limit 1;

  update public.customers set reward_credits = reward_credits - 1 where id = p_customer_id;
  insert into public.redemptions (merchant_id, customer_id, reward_id, reward_title, staff_id, created_by)
  values (v_customer.merchant_id, p_customer_id, v_reward.id, coalesce(v_reward.title, 'Beloning'), v_staff, auth.uid());

  return jsonb_build_object('reward_title', coalesce(v_reward.title, 'Beloning'),
                            'reward_credits', v_customer.reward_credits - 1);
end;
$$;

-- ---------------------------------------------------------------------
-- Correctie: stempels bij of af, met verplichte reden.
-- Een correctie geeft geen beloning: het nieuwe saldo moet onder het doel blijven.
-- ---------------------------------------------------------------------
create or replace function public.adjust_stamps(p_customer_id uuid, p_delta integer, p_reason text, p_staff_token text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer public.customers;
  v_goal     integer;
  v_staff    uuid;
  v_new      integer;
begin
  select * into v_customer from public.customers where id = p_customer_id for update;
  if not found or not private.can_access_merchant(v_customer.merchant_id) then
    raise exception 'Onbekende klant' using errcode = 'P0002';
  end if;
  v_staff := private.acting_staff(v_customer.merchant_id, p_staff_token);

  if char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Geef een reden op (minstens 3 tekens)' using errcode = '22023';
  end if;
  if p_delta is null or p_delta = 0 or abs(p_delta) > 50 then
    raise exception 'Kies een aantal stempels om bij te tellen of af te trekken' using errcode = '22023';
  end if;

  select stamp_goal into v_goal from public.merchants where id = v_customer.merchant_id;
  v_new := v_customer.stamp_balance + p_delta;
  if v_new < 0 then
    raise exception 'De klant heeft maar % stempels', v_customer.stamp_balance using errcode = '22023';
  end if;
  if v_new >= v_goal then
    raise exception 'Een correctie kan de kaart niet vol maken (max. % stempels). Keur stempels goed via de kassa.', v_goal - 1
      using errcode = '22023';
  end if;

  insert into public.adjustments (merchant_id, customer_id, staff_id, kind, delta, old_balance, new_balance, reason, created_by)
  values (v_customer.merchant_id, p_customer_id, v_staff, 'stamps', p_delta, v_customer.stamp_balance, v_new,
          trim(p_reason), auth.uid());
  update public.customers set stamp_balance = v_new where id = p_customer_id;

  return jsonb_build_object('stamp_balance', v_new);
end;
$$;

-- ---------------------------------------------------------------------
-- Medewerkers beheren
-- ---------------------------------------------------------------------

-- Aanmelden aan de kassa met naam + pincode. Na 5 foute pogingen 5 minuten geblokkeerd.
create or replace function public.staff_unlock(p_staff_id uuid, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff public.staff;
  v_token text;
begin
  select * into v_staff from public.staff where id = p_staff_id for update;
  if not found or not v_staff.active or not private.can_access_merchant(v_staff.merchant_id) then
    raise exception 'Onbekende medewerker' using errcode = 'P0002';
  end if;
  if v_staff.locked_until is not null and v_staff.locked_until > now() then
    raise exception 'Te veel foute pogingen. Probeer het over enkele minuten opnieuw.' using errcode = 'P0001', hint = 'locked';
  end if;
  if v_staff.pin_hash is null or extensions.crypt(coalesce(p_pin, ''), v_staff.pin_hash) <> v_staff.pin_hash then
    update public.staff
       set failed_attempts = failed_attempts + 1,
           locked_until = case when failed_attempts + 1 >= 5 then now() + interval '5 minutes' end
     where id = p_staff_id;
    -- de mislukte poging moet bewaard blijven, dus geen exception maar een fout-antwoord
    return jsonb_build_object('ok', false, 'error', 'Verkeerde pincode');
  end if;

  update public.staff set failed_attempts = 0, locked_until = null where id = p_staff_id;
  delete from public.staff_sessions where expires_at < now();

  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.staff_sessions (token_hash, staff_id, merchant_id, user_id)
  values (encode(extensions.digest(v_token, 'sha256'), 'hex'), v_staff.id, v_staff.merchant_id, auth.uid());

  return jsonb_build_object('ok', true, 'token', v_token, 'staff_id', v_staff.id,
                            'display_name', v_staff.display_name, 'is_manager', v_staff.is_manager);
end;
$$;

create or replace function public.staff_lock(p_staff_token text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.staff_sessions
   where token_hash = encode(extensions.digest(coalesce(p_staff_token, ''), 'sha256'), 'hex');
$$;

-- Medewerker toevoegen of wijzigen (naam, pincode, beheerder, actief).
create or replace function public.save_staff(
  p_merchant_id uuid,
  p_staff_id uuid,
  p_display_name text,
  p_pin text default null,
  p_is_manager boolean default false,
  p_active boolean default true,
  p_staff_token text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id   uuid := p_staff_id;
  v_name text := trim(coalesce(p_display_name, ''));
  v_mode boolean;
begin
  perform private.acting_staff(p_merchant_id, p_staff_token, true);
  if char_length(v_name) < 1 or char_length(v_name) > 40 then
    raise exception 'Geef een naam op (max. 40 tekens)' using errcode = '22023';
  end if;
  if p_pin is not null and p_pin !~ '^[0-9]{4,6}$' then
    raise exception 'De pincode bestaat uit 4 tot 6 cijfers' using errcode = '22023';
  end if;

  if v_id is null then
    if p_pin is null then
      raise exception 'Kies een pincode voor de nieuwe medewerker' using errcode = '22023';
    end if;
    insert into public.staff (merchant_id, display_name, pin_hash, is_manager, active)
    values (p_merchant_id, v_name, extensions.crypt(p_pin, extensions.gen_salt('bf')), coalesce(p_is_manager, false),
            coalesce(p_active, true))
    returning id into v_id;
  else
    update public.staff
       set display_name = v_name,
           pin_hash = case when p_pin is null then pin_hash else extensions.crypt(p_pin, extensions.gen_salt('bf')) end,
           failed_attempts = case when p_pin is null then failed_attempts else 0 end,
           locked_until = case when p_pin is null then locked_until end,
           is_manager = coalesce(p_is_manager, false),
           active = coalesce(p_active, true)
     where id = v_id and merchant_id = p_merchant_id;
    if not found then raise exception 'Onbekende medewerker' using errcode = 'P0002'; end if;
    if not coalesce(p_active, true) then
      delete from public.staff_sessions where staff_id = v_id;
    end if;
  end if;

  -- Met de optie aan moet er altijd een actieve beheerder overblijven
  select staff_mode into v_mode from public.merchants where id = p_merchant_id;
  if v_mode and not exists (select 1 from public.staff
                             where merchant_id = p_merchant_id and active and is_manager and pin_hash is not null) then
    raise exception 'Er moet minstens één actieve beheerder blijven' using errcode = '22023';
  end if;
  return v_id;
exception
  when unique_violation then
    raise exception 'Er is al een medewerker met die naam' using errcode = '23505';
end;
$$;

-- De medewerkersoptie aan- of uitzetten.
create or replace function public.set_staff_mode(p_merchant_id uuid, p_on boolean, p_staff_token text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.acting_staff(p_merchant_id, p_staff_token, true);
  if p_on and not exists (select 1 from public.staff
                           where merchant_id = p_merchant_id and active and is_manager and pin_hash is not null) then
    raise exception 'Maak eerst een beheerder met pincode aan' using errcode = '22023';
  end if;
  update public.merchants set staff_mode = coalesce(p_on, false) where id = p_merchant_id;
  if not coalesce(p_on, false) then
    delete from public.staff_sessions where merchant_id = p_merchant_id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Logboek: alle bezoeken, correcties, inwisselingen en weigeringen
-- ---------------------------------------------------------------------
create or replace function public.activity_log(
  p_merchant_id uuid,
  p_limit integer default 100,
  p_customer_id uuid default null,
  p_staff_token text default null
)
returns table (
  at          timestamptz,
  kind        text,
  customer_id uuid,
  customer    text,
  amount      integer,
  detail      text,
  staff       text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- De geschiedenis van één klant mag elke medewerker zien; het volledige logboek enkel een beheerder.
  perform private.acting_staff(p_merchant_id, p_staff_token, p_customer_id is null);

  return query
  select * from (
    select v.created_at, 'visit'::text, v.customer_id, trim(c.first_name || ' ' || coalesce(c.last_name, '')),
           v.stamps,
           case when v.rewards_earned > 0 then v.rewards_earned || ' beloning(en) verdiend' end,
           s.display_name
      from public.visits v
      join public.customers c on c.id = v.customer_id
      left join public.staff s on s.id = v.staff_id
     where v.merchant_id = p_merchant_id and (p_customer_id is null or v.customer_id = p_customer_id)
    union all
    select a.created_at, 'adjustment', a.customer_id, trim(c.first_name || ' ' || coalesce(c.last_name, '')),
           a.delta, a.reason, s.display_name
      from public.adjustments a
      join public.customers c on c.id = a.customer_id
      left join public.staff s on s.id = a.staff_id
     where a.merchant_id = p_merchant_id and (p_customer_id is null or a.customer_id = p_customer_id)
    union all
    select r.created_at, 'redemption', r.customer_id, trim(c.first_name || ' ' || coalesce(c.last_name, '')),
           1, r.reward_title, s.display_name
      from public.redemptions r
      join public.customers c on c.id = r.customer_id
      left join public.staff s on s.id = r.staff_id
     where r.merchant_id = p_merchant_id and (p_customer_id is null or r.customer_id = p_customer_id)
    union all
    select q.decided_at, 'rejected', q.customer_id, trim(c.first_name || ' ' || coalesce(c.last_name, '')),
           0, null, s.display_name
      from public.scan_requests q
      join public.customers c on c.id = q.customer_id
      left join public.staff s on s.id = q.decided_staff_id
     where q.merchant_id = p_merchant_id and q.status = 'rejected'
       and (p_customer_id is null or q.customer_id = p_customer_id)
  ) log
  order by 1 desc
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;

-- ---------------------------------------------------------------------
-- Rechten op de functies
-- ---------------------------------------------------------------------
revoke all on function public.approve_request(uuid, integer, text) from public, anon;
revoke all on function public.reject_request(uuid, text) from public, anon;
revoke all on function public.award_stamps(uuid, integer, text) from public, anon;
revoke all on function public.redeem_reward(uuid, text) from public, anon;
revoke all on function public.adjust_stamps(uuid, integer, text, text) from public, anon;
revoke all on function public.staff_unlock(uuid, text) from public, anon;
revoke all on function public.staff_lock(text) from public, anon;
revoke all on function public.save_staff(uuid, uuid, text, text, boolean, boolean, text) from public, anon;
revoke all on function public.set_staff_mode(uuid, boolean, text) from public, anon;
revoke all on function public.activity_log(uuid, integer, uuid, text) from public, anon;

grant execute on function public.approve_request(uuid, integer, text) to authenticated, service_role;
grant execute on function public.reject_request(uuid, text) to authenticated, service_role;
grant execute on function public.award_stamps(uuid, integer, text) to authenticated, service_role;
grant execute on function public.redeem_reward(uuid, text) to authenticated, service_role;
grant execute on function public.adjust_stamps(uuid, integer, text, text) to authenticated, service_role;
grant execute on function public.staff_unlock(uuid, text) to authenticated, service_role;
grant execute on function public.staff_lock(text) to authenticated, service_role;
grant execute on function public.save_staff(uuid, uuid, text, text, boolean, boolean, text) to authenticated, service_role;
grant execute on function public.set_staff_mode(uuid, boolean, text) to authenticated, service_role;
grant execute on function public.activity_log(uuid, integer, uuid, text) to authenticated, service_role;
