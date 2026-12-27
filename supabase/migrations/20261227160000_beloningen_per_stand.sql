-- =====================================================================
-- Meerdere beloningen op één kaart (zie 0016)
--
-- * rewards mag nu meerdere drempels per zaak hebben, bv. 5 en 10 stempels.
--   De hoogste drempel is altijd de volle kaart; daarna begint ze op 0.
-- * customer_rewards: elke verdiende beloning apart, met haar eigen naam.
--   customers.reward_credits blijft het aantal dat nog openstaat.
-- * redeem_reward kan een bepaalde beloning inwisselen.
-- * merchants.euro_per_stamp: de kassa tikt het bedrag in, de database rekent
--   het om naar stempels en bewaart het bij het bezoek (visits.amount).
-- * admin_set_rewards: de beheerder stelt dat allemaal in.
-- =====================================================================

alter table public.merchants add column euro_per_stamp integer check (euro_per_stamp between 1 and 1000);
comment on column public.merchants.euro_per_stamp is
  'De kassa geeft 1 stempel per volle schijf van dit bedrag. Leeg = de kassa kiest zelf het aantal.';

-- ---------------------------------------------------------------------
-- Verdiende beloningen
-- ---------------------------------------------------------------------
alter table public.customers add column card_round integer not null default 0;
comment on column public.customers.card_round is 'Hoeveel volle kaarten de klant al had.';

create table public.customer_rewards (
  id          uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  reward_id   uuid references public.rewards (id) on delete set null,
  title       text not null,
  threshold   integer not null,
  card_round  integer not null,
  earned_at   timestamptz not null default clock_timestamp(),
  redeemed_at timestamptz,
  -- Een correctie naar beneden geeft dezelfde beloning geen tweede keer.
  unique (customer_id, card_round, threshold)
);
create index customer_rewards_merchant_idx on public.customer_rewards (merchant_id);
create trigger customer_rewards_same_merchant before insert or update on public.customer_rewards
  for each row execute function private.check_customer_same_merchant();
alter table public.customer_rewards enable row level security;
create policy "verdiende beloningen van eigen zaak lezen" on public.customer_rewards
  for select to authenticated using ((select private.can_access_merchant(merchant_id)));
revoke all on public.customer_rewards from anon, authenticated;
grant select on public.customer_rewards to authenticated;
grant all on public.customer_rewards to service_role;

-- De beloningen van een zaak, van laag naar hoog. De hoogste hoort altijd bij de volle kaart.
create or replace function public.reward_tiers(p_merchant_id uuid)
returns table (reward_id uuid, title text, threshold integer)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct on (t.pos) t.id, t.title, t.pos
    from (select r.id, r.title, r.threshold,
                 case when row_number() over (order by r.threshold desc, r.created_at, r.id) = 1 then m.stamp_goal
                      else least(r.threshold, m.stamp_goal) end as pos
            from public.rewards r
            join public.merchants m on m.id = r.merchant_id
           where r.merchant_id = p_merchant_id and r.kind = 'stamps' and r.active) t
   order by t.pos, t.threshold desc;
$$;
revoke all on function public.reward_tiers(uuid) from public, anon, authenticated;
grant execute on function public.reward_tiers(uuid) to service_role;

-- Bestaand tegoed omzetten (negatieve ronde: van vóór deze wijziging)
insert into public.customer_rewards (merchant_id, customer_id, reward_id, title, threshold, card_round)
select c.merchant_id, c.id, t.reward_id, coalesce(t.title, 'Beloning'), m.stamp_goal, -n
  from public.customers c
  join public.merchants m on m.id = c.merchant_id
  cross join lateral generate_series(1, c.reward_credits) n
  left join lateral (select * from public.reward_tiers(m.id) order by threshold desc limit 1) t on true;

-- ---------------------------------------------------------------------
-- Kernregel: stempels bijschrijven.
-- Elke drempel die de klant passeert geeft een beloning. Volle kaart -> terug naar 0,
-- overschot loopt door. Voorbeeld (5 en 10): 4 + 7 = 2 beloningen en 1 stempel.
-- ---------------------------------------------------------------------
create or replace function private.add_stamps(p_customer_id uuid, p_count integer)
returns table (new_balance integer, rewards_earned integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer public.customers;
  v_goal     integer;
  v_total    integer;
begin
  select * into v_customer from public.customers where id = p_customer_id for update;
  select stamp_goal into v_goal from public.merchants where id = v_customer.merchant_id;
  v_total := v_customer.stamp_balance + p_count;

  insert into public.customer_rewards (merchant_id, customer_id, reward_id, title, threshold, card_round)
  select v_customer.merchant_id, p_customer_id, t.reward_id, t.title, t.threshold, v_customer.card_round + r
    from generate_series(0, v_total / v_goal) r
    cross join (
      select * from public.reward_tiers(v_customer.merchant_id)
      union all
      -- Zaak zonder ingestelde beloning: een volle kaart telt toch
      select null, 'Beloning', v_goal
       where not exists (select 1 from public.reward_tiers(v_customer.merchant_id))
    ) t
   where r * v_goal + t.threshold > v_customer.stamp_balance
     and r * v_goal + t.threshold <= v_total
   order by r, t.threshold
  on conflict (customer_id, card_round, threshold) do nothing;
  get diagnostics rewards_earned = row_count;

  new_balance := v_total % v_goal;
  update public.customers
     set stamp_balance  = new_balance,
         card_round     = card_round + v_total / v_goal,
         reward_credits = reward_credits + rewards_earned
   where id = p_customer_id;
  return next;
end;
$$;
revoke all on function private.add_stamps(uuid, integer) from public, authenticated;

-- Nieuw: het aankoopbedrag, en de kassa ziet meteen welke beloning erbij kwam.
drop function public.approve_request(uuid, integer, text);
drop function public.award_stamps(uuid, integer, text);
drop function private.award_visit(uuid, integer, uuid);

create function private.award_visit(p_customer_id uuid, p_count integer, p_staff_id uuid, p_amount numeric)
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

  if p_amount is not null then
    if v_merchant.euro_per_stamp is null then
      raise exception 'Deze zaak werkt niet met bedragen' using errcode = '22023';
    end if;
    -- Enkel volle schijven tellen; de rest gaat niet mee naar de volgende aankoop.
    p_count := floor(p_amount / v_merchant.euro_per_stamp);
    if p_count < 1 then
      raise exception 'Een stempel is er vanaf € %', v_merchant.euro_per_stamp using errcode = '22023';
    end if;
  end if;
  if p_count is null or p_count < 1 or p_count > 20 then
    raise exception 'Aantal moet tussen 1 en 20 liggen' using errcode = '22023';
  end if;
  if private.visits_today(p_customer_id) >= v_merchant.max_visits_per_day then
    raise exception 'Deze klant kreeg vandaag al stempels' using errcode = 'P0001', hint = 'daily_limit';
  end if;

  select * into v_result from private.add_stamps(p_customer_id, p_count);

  insert into public.visits (merchant_id, customer_id, staff_id, stamps, amount, rewards_earned, created_by)
  values (v_customer.merchant_id, p_customer_id, p_staff_id, p_count, p_amount, v_result.rewards_earned, auth.uid())
  returning id into v_visit_id;

  update public.customers set last_visit_at = now() where id = p_customer_id;

  return jsonb_build_object(
    'visit_id', v_visit_id,
    'stamps_added', p_count,
    'stamp_balance', v_result.new_balance,
    'rewards_earned', v_result.rewards_earned,
    'earned_titles', (select coalesce(jsonb_agg(e.title order by e.earned_at), '[]'::jsonb)
                        from (select title, earned_at from public.customer_rewards
                               where customer_id = p_customer_id
                               order by earned_at desc limit v_result.rewards_earned) e),
    'reward_credits', (select reward_credits from public.customers where id = p_customer_id)
  );
end;
$$;
revoke all on function private.award_visit(uuid, integer, uuid, numeric) from public, authenticated;

create or replace function public.approve_request(p_request_id uuid, p_count integer default 1, p_staff_token text default null, p_amount numeric default null)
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

  v_result := private.award_visit(v_request.customer_id, p_count, v_staff, p_amount);

  update public.scan_requests
     set status = 'approved', stamps_awarded = (v_result ->> 'stamps_added')::int,
         rewards_earned = (v_result ->> 'rewards_earned')::int,
         visit_id = (v_result ->> 'visit_id')::uuid,
         decided_by = auth.uid(), decided_staff_id = v_staff, decided_at = now()
   where id = p_request_id;
  return v_result;
end;
$$;

create or replace function public.award_stamps(p_customer_id uuid, p_count integer default 1, p_staff_token text default null, p_amount numeric default null)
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
  return private.award_visit(p_customer_id, p_count, private.acting_staff(v_merchant_id, p_staff_token), p_amount);
end;
$$;

-- Logboek: ook het bedrag van de aankoop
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
           nullif(concat_ws(' · ', '€ ' || replace(v.amount::text, '.', ','),
                            case when v.rewards_earned > 0 then v.rewards_earned || ' beloning(en) verdiend' end), ''),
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

revoke all on function public.approve_request(uuid, integer, text, numeric) from public, anon;
revoke all on function public.award_stamps(uuid, integer, text, numeric) from public, anon;
grant execute on function public.approve_request(uuid, integer, text, numeric) to authenticated, service_role;
grant execute on function public.award_stamps(uuid, integer, text, numeric) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Inwisselen: een bepaalde beloning, of zonder keuze de oudste
-- ---------------------------------------------------------------------
drop function public.redeem_reward(uuid, text);
create function public.redeem_reward(
  p_customer_id uuid, p_staff_token text default null, p_customer_reward_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer public.customers;
  v_earned   public.customer_rewards;
  v_staff    uuid;
begin
  select * into v_customer from public.customers where id = p_customer_id for update;
  if not found or not private.can_access_merchant(v_customer.merchant_id) then
    raise exception 'Onbekende klant' using errcode = 'P0002';
  end if;
  v_staff := private.acting_staff(v_customer.merchant_id, p_staff_token);

  update public.customer_rewards set redeemed_at = now()
   where id = (select id from public.customer_rewards
                where customer_id = p_customer_id and redeemed_at is null
                  and (p_customer_reward_id is null or id = p_customer_reward_id)
                order by earned_at limit 1)
  returning * into v_earned;
  if not found then
    raise exception 'Deze klant heeft geen beloning tegoed' using errcode = 'P0001', hint = 'no_credit';
  end if;

  update public.customers set reward_credits = reward_credits - 1 where id = p_customer_id;
  insert into public.redemptions (merchant_id, customer_id, reward_id, reward_title, staff_id, created_by)
  values (v_customer.merchant_id, p_customer_id, v_earned.reward_id, v_earned.title, v_staff, auth.uid());

  return jsonb_build_object('reward_title', v_earned.title, 'reward_credits', v_customer.reward_credits - 1);
end;
$$;
revoke all on function public.redeem_reward(uuid, text, uuid) from public, anon;
grant execute on function public.redeem_reward(uuid, text, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Klantenpagina
-- ---------------------------------------------------------------------
create or replace function public.public_merchant(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', m.id, 'slug', m.slug, 'name', m.name, 'branding', m.branding,
    'customer_page', case when private.page_button_on(m.customer_page, 'wifi') then m.customer_page
                          else m.customer_page - 'wifi_ssid' - 'wifi_password' end,
    'loyalty_mode', m.loyalty_mode, 'stamp_goal', m.stamp_goal, 'is_demo', m.is_demo,
    -- beloning bij de volle kaart
    'reward_title', (select t.title from public.reward_tiers(m.id) t order by t.threshold desc limit 1),
    'rewards', coalesce((select jsonb_agg(jsonb_build_object('threshold', t.threshold, 'title', t.title) order by t.threshold)
                           from public.reward_tiers(m.id) t), '[]'::jsonb),
    'welcome_gift', m.welcome_gift, 'euro_per_stamp', m.euro_per_stamp
  )
  from public.merchants m where m.slug = lower(p_slug);
$$;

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
  v_next     record;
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

  -- Eerstvolgende beloning op deze kaart
  select t.title, t.threshold into v_next from public.reward_tiers(v_merchant.id) t
   where t.threshold > v_customer.stamp_balance order by t.threshold limit 1;

  return jsonb_build_object(
    'first_name', v_customer.first_name,
    'stamp_balance', v_customer.stamp_balance,
    'stamp_goal', v_merchant.stamp_goal,
    'reward_credits', v_customer.reward_credits,
    'open_rewards', coalesce((select jsonb_agg(cr.title order by cr.earned_at) from public.customer_rewards cr
                               where cr.customer_id = v_customer.id and cr.redeemed_at is null), '[]'::jsonb),
    'welcome_gift', v_customer.welcome_gift,
    'next_reward', case when v_next.title is not null
                        then jsonb_build_object('title', v_next.title, 'threshold', v_next.threshold) end,
    'near_reward', v_merchant.near_reward_threshold > 0
                   and coalesce(v_next.threshold, v_merchant.stamp_goal) - v_customer.stamp_balance
                       between 1 and v_merchant.near_reward_threshold,
    'pending_request_id', v_pending.id,
    'pending_number', v_pending.number,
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

-- ---------------------------------------------------------------------
-- Wallet-kaart ook bijwerken als het welkomstcadeau gegeven is
-- (het toekennen zelf gebeurt terwijl de kaart gemaakt wordt).
-- ---------------------------------------------------------------------
drop trigger customers_wallet_sync on public.customers;
create or replace function private.queue_wallet_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_key text;
begin
  if (new.stamp_balance, new.reward_credits) is not distinct from (old.stamp_balance, old.reward_credits)
     and (old.welcome_gift is null or new.welcome_gift is not distinct from old.welcome_gift) then
    return new;
  end if;
  if not exists (select 1 from public.wallet_passes where customer_id = new.id)
     and not exists (select 1 from public.push_subscriptions where customer_id = new.id) then
    return new;
  end if;
  select value into v_url from private.app_config where key = 'functions_url';
  select value into v_key from private.app_config where key = 'anon_key';
  if v_url is null or v_key is null or to_regproc('net.http_post') is null then
    return new;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using v_url || '/wallet-sync',
          jsonb_build_object('customer_id', new.id),
          jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key, 'apikey', v_key);
  return new;
exception when others then
  -- Een probleem met de Wallet mag nooit het stempelen zelf tegenhouden.
  raise warning 'wallet-sync niet ingepland: %', sqlerrm;
  return new;
end;
$$;

create trigger customers_wallet_sync
  after update of stamp_balance, reward_credits, welcome_gift on public.customers
  for each row execute function private.queue_wallet_sync();

-- ---------------------------------------------------------------------
-- Beheer: beloningen en welkomstcadeau van een zaak instellen
-- p_rewards: [{"threshold": 5, "title": "5 % korting"}, …], met één bij de volle kaart
-- ---------------------------------------------------------------------
create or replace function public.admin_set_rewards(p_merchant_id uuid, p_rewards jsonb, p_welcome_gift text default null, p_euro_per_stamp integer default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_goal integer;
  v_gift text := nullif(trim(p_welcome_gift), '');
  v_row  record;
  v_keep integer[] := '{}';
begin
  if not private.is_platform_admin() or coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'Enkel voor de beheerder met tweestapsverificatie' using errcode = '42501';
  end if;
  select stamp_goal into v_goal from public.merchants where id = p_merchant_id for update;
  if not found then raise exception 'Zaak niet gevonden' using errcode = 'P0002'; end if;
  if p_rewards is null or jsonb_typeof(p_rewards) <> 'array' or jsonb_array_length(p_rewards) not between 1 and 5 then
    raise exception 'Geef 1 tot 5 beloningen op' using errcode = '22023';
  end if;
  if char_length(v_gift) not between 2 and 80 then
    raise exception 'Welkomstcadeau: 2 tot 80 tekens' using errcode = '22023';
  end if;

  if p_euro_per_stamp not between 1 and 1000 then
    raise exception 'Bedrag per stempel: tussen € 1 en € 1000' using errcode = '22023';
  end if;

  for v_row in select x.threshold, trim(x.title) as title
                 from jsonb_to_recordset(p_rewards) x(threshold integer, title text) loop
    if v_row.threshold is null or v_row.threshold not between 1 and v_goal then
      raise exception 'Het aantal stempels moet tussen 1 en % liggen', v_goal using errcode = '22023';
    end if;
    if v_row.threshold = any (v_keep) then
      raise exception 'Er zijn twee beloningen bij % stempels', v_row.threshold using errcode = '22023';
    end if;
    if char_length(coalesce(v_row.title, '')) not between 2 and 80 then
      raise exception 'Beloning: 2 tot 80 tekens' using errcode = '22023';
    end if;
    v_keep := v_keep || v_row.threshold;
  end loop;
  if not v_goal = any (v_keep) then
    raise exception 'Geef ook een beloning bij de volle kaart (% stempels)', v_goal using errcode = '22023';
  end if;

  -- Oude beloningen blijven bestaan (inactief), zodat het logboek blijft kloppen.
  update public.rewards set active = false where merchant_id = p_merchant_id and kind = 'stamps' and active;
  for v_row in select x.threshold, trim(x.title) as title
                 from jsonb_to_recordset(p_rewards) x(threshold integer, title text) loop
    update public.rewards set active = true, title = v_row.title
     where id = (select id from public.rewards
                  where merchant_id = p_merchant_id and kind = 'stamps' and threshold = v_row.threshold
                  order by created_at limit 1);
    if not found then
      insert into public.rewards (merchant_id, kind, threshold, title)
      values (p_merchant_id, 'stamps', v_row.threshold, v_row.title);
    end if;
  end loop;

  -- Ook updated_at verandert: zo weet daily-quote dat de kaarten bijgewerkt moeten worden.
  update public.merchants set welcome_gift = v_gift, euro_per_stamp = p_euro_per_stamp where id = p_merchant_id;
end;
$$;
revoke all on function public.admin_set_rewards(uuid, jsonb, text, integer) from public, anon;
grant execute on function public.admin_set_rewards(uuid, jsonb, text, integer) to authenticated;

-- admin_set_branding: de naam van de beloning is die van de volle kaart, niet de laagste.
create or replace function public.admin_set_branding(
  p_merchant_id uuid,
  p_branding jsonb,
  p_reward_title text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old   jsonb;
  v_new   jsonb := '{}'::jsonb;
  v_key   text;
  v_val   text;
  v_logo  jsonb;
begin
  if not private.is_platform_admin() then
    raise exception 'Enkel voor de platformbeheerder' using errcode = '42501';
  end if;
  if coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'Bevestig eerst met uw tweestapsverificatie' using errcode = '42501';
  end if;
  select branding into v_old from public.merchants where id = p_merchant_id for update;
  if not found then raise exception 'Zaak niet gevonden' using errcode = 'P0002'; end if;
  if jsonb_typeof(coalesce(p_branding, '{}'::jsonb)) <> 'object' then
    raise exception 'Ongeldige huisstijl' using errcode = '22023';
  end if;

  -- Kleuren
  foreach v_key in array array['primary_color', 'background_color', 'accent_color', 'highlight_color'] loop
    v_val := nullif(trim(p_branding ->> v_key), '');
    if v_val is not null then
      if v_val !~ '^#[0-9a-fA-F]{6}$' then
        raise exception 'Kleur % moet de vorm #RRGGBB hebben', v_key using errcode = '22023';
      end if;
      v_new := v_new || jsonb_build_object(v_key, lower(v_val));
    end if;
  end loop;

  -- Slogan
  v_val := nullif(trim(p_branding ->> 'tagline'), '');
  if v_val is not null then
    if char_length(v_val) > 60 then raise exception 'Slogan: max. 60 tekens' using errcode = '22023'; end if;
    v_new := v_new || jsonb_build_object('tagline', v_val);
  end if;

  -- Links op de Wallet-kaart: website en reviews (enkel https)
  foreach v_key in array array['website_url', 'review_url'] loop
    v_val := nullif(trim(p_branding ->> v_key), '');
    if v_val is not null then
      if v_val !~ '^https://[^[:space:]<>"]{3,}$' or char_length(v_val) > 300 then
        raise exception 'De link moet beginnen met https:// (max. 300 tekens)' using errcode = '22023';
      end if;
      v_new := v_new || jsonb_build_object(v_key, v_val);
    end if;
  end loop;

  -- Quote van de dag op de Wallet-kaart: enkel bewaren als ze aan staat
  if p_branding -> 'daily_quote' = 'true'::jsonb then
    v_new := v_new || jsonb_build_object('daily_quote', true);
  end if;

  -- Logo-afbeelding: enkel uit onze eigen opslag "logos"
  v_val := nullif(trim(p_branding ->> 'logo_url'), '');
  if v_val is not null then
    if v_val !~ '^https://[a-z0-9.-]+/storage/v1/object/public/logos/[A-Za-z0-9._/-]+$'
       and v_val !~ '^http://(127\.0\.0\.1|localhost)(:[0-9]+)?/storage/v1/object/public/logos/[A-Za-z0-9._/-]+$' then
      raise exception 'Het logo moet via het Huisstijl-scherm opgeladen worden' using errcode = '22023';
    end if;
    v_new := v_new || jsonb_build_object('logo_url', v_val);
  end if;

  -- Tekstlogo (titel + regel eronder); de broodtekening blijft enkel voor de demozaak
  v_logo := p_branding -> 'logo_text';
  if v_logo is not null and jsonb_typeof(v_logo) = 'object' and nullif(trim(v_logo ->> 'title'), '') is not null then
    if char_length(trim(v_logo ->> 'title')) > 40 or char_length(coalesce(trim(v_logo ->> 'subtitle'), '')) > 40 then
      raise exception 'Tekstlogo: max. 40 tekens per regel' using errcode = '22023';
    end if;
    v_new := v_new || jsonb_build_object('logo_text', jsonb_strip_nulls(jsonb_build_object(
      'title', trim(v_logo ->> 'title'),
      'subtitle', nullif(trim(v_logo ->> 'subtitle'), ''),
      'illustration', case when v_logo ->> 'illustration' = 'sourdough' then 'sourdough' end
    )));
  end if;

  -- Velden die dit scherm niet beheert (bv. een apart Wallet-logo) blijven staan
  if v_old ? 'wallet_logo_url' then
    v_new := v_new || jsonb_build_object('wallet_logo_url', v_old -> 'wallet_logo_url');
  end if;

  update public.merchants set branding = v_new where id = p_merchant_id;

  -- Naam van de beloning bij de volle kaart
  if nullif(trim(p_reward_title), '') is not null then
    if char_length(trim(p_reward_title)) > 80 then
      raise exception 'Beloning: max. 80 tekens' using errcode = '22023';
    end if;
    update public.rewards set title = trim(p_reward_title)
     where id = (select id from public.rewards
                  where merchant_id = p_merchant_id and kind = 'stamps' and active
                  order by threshold desc limit 1);
    if not found then
      -- Nieuwe zaak zonder beloning: aanmaken bij een volle kaart
      insert into public.rewards (merchant_id, kind, threshold, title)
      select p_merchant_id, 'stamps', m.stamp_goal, trim(p_reward_title)
        from public.merchants m where m.id = p_merchant_id;
    end if;
  end if;

  return v_new;
end;
$$;

-- ---------------------------------------------------------------------
-- Lucky Meat, gevraagd door Rune op 27 december 2026: welkomstburger,
-- 1 stempel per € 25, 5 stempels = 5 % korting, 10 stempels = 10 % korting en opnieuw beginnen.
-- ---------------------------------------------------------------------
insert into public.rewards (merchant_id, kind, threshold, title)
select id, 'stamps', 5, '5 % korting' from public.merchants where slug = 'lucky-meat';
update public.merchants set welcome_gift = 'Gratis entrecôte burger', euro_per_stamp = 25 where slug = 'lucky-meat';

-- Welkomstmail van Lucky Meat: 'stempels' in plaats van 'punten' (gevraagd door Rune op 27 december 2026).
update public.merchant_welcome_mail w
   set body =
$mail$Hallo {{voornaam}},

Bedankt voor je aanmelding bij {{zaak}}! Je digitale klantenkaart is actief en je zit vanaf nu in ons loyaliteitsprogramma.

**Hoe werkt het?**
- Bij elke aankoop kan je stempels verdienen
- Je stempels zie je altijd op je Wallet-kaart op je gsm
- Spaar stempels en wissel ze in voor kortingen en gratis producten

**Wat zit erin voor jou?**
- Extra kortingen op speciale dagen en je verjaardag
- Als eerste op de hoogte van nieuwe producten en acties
- Beloningen sparen via je digitale klantenkaart

**En om het te vieren:** bij je eerste aankoop met je digitale klantenkaart krijg je een gratis entrecôte burger cadeau! Toon gewoon je klantenkaart aan de kassa.

Tot snel bij {{zaak}}!$mail$
  from public.merchants m
 where m.id = w.merchant_id and m.slug = 'lucky-meat';
