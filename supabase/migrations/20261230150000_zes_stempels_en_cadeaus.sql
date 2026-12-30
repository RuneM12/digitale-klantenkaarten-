-- =====================================================================
-- Zes stempels, en altijd stempels en cadeaus toevoegen (zie 0027)
--
-- * admin_set_rewards: de hoogste beloning bepaalt hoeveel stempels er op de kaart staan.
--   Wie al genoeg stempels heeft voor de kortere kaart, krijgt meteen zijn beloning.
-- * adjust_stamps: stempels bijtellen mag de kaart ook vol maken. De klant krijgt dan de
--   beloning en het overschot loopt door, net als aan de kassa.
-- * give_customer_gift: een los cadeau geven aan een klant, los van zijn stempels.
-- * Rune The Baker: 6 stempels in plaats van 10.
-- =====================================================================

-- Los cadeau: een beloning zonder aantal stempels.
alter table public.customer_rewards alter column threshold drop not null;
comment on column public.customer_rewards.threshold is 'Bij hoeveel stempels verdiend. Leeg = een los cadeau van de zaak.';
alter table public.customer_rewards add column staff_id uuid references public.staff (id) on delete set null;
comment on column public.customer_rewards.staff_id is 'Medewerker die het losse cadeau gaf.';

create or replace function public.give_customer_gift(p_customer_id uuid, p_title text, p_staff_token text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer public.customers;
  v_staff    uuid;
  v_title    text := trim(coalesce(p_title, ''));
begin
  select * into v_customer from public.customers where id = p_customer_id for update;
  if not found or not private.can_access_merchant(v_customer.merchant_id) then
    raise exception 'Onbekende klant' using errcode = 'P0002';
  end if;
  v_staff := private.acting_staff(v_customer.merchant_id, p_staff_token);
  if char_length(v_title) not between 2 and 80 then
    raise exception 'Cadeau: 2 tot 80 tekens' using errcode = '22023';
  end if;

  insert into public.customer_rewards (merchant_id, customer_id, title, threshold, card_round, staff_id)
  values (v_customer.merchant_id, p_customer_id, v_title, null, v_customer.card_round, v_staff);
  -- Dit werkt ook de Wallet-kaart bij en verstuurt de melding (customers_wallet_sync).
  update public.customers set reward_credits = reward_credits + 1 where id = p_customer_id;
  return jsonb_build_object('gift', v_title);
end;
$$;
revoke all on function public.give_customer_gift(uuid, text, text) from public, anon;
grant execute on function public.give_customer_gift(uuid, text, text) to authenticated;

-- Stempels bijtellen of aftrekken, zonder bovengrens
create or replace function public.adjust_stamps(p_customer_id uuid, p_delta integer, p_reason text, p_staff_token text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer public.customers;
  v_staff    uuid;
  v_new      integer;
  v_earned   integer := 0;
  v_dropped  integer;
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

  v_new := v_customer.stamp_balance + p_delta;
  if v_new < 0 then
    raise exception 'De klant heeft maar % stempels', v_customer.stamp_balance using errcode = '22023';
  end if;
  insert into public.adjustments (merchant_id, customer_id, staff_id, kind, delta, old_balance, new_balance, reason, created_by)
  -- new_balance is hier de som, ook als de kaart daarmee vol raakt en opnieuw begint
  values (v_customer.merchant_id, p_customer_id, v_staff, 'stamps', p_delta, v_customer.stamp_balance, v_new,
          trim(p_reason), auth.uid());

  if p_delta > 0 then
    select a.new_balance, a.rewards_earned into v_new, v_earned from private.add_stamps(p_customer_id, p_delta) a;
  else
    delete from public.customer_rewards
     where customer_id = p_customer_id and card_round = v_customer.card_round
       and threshold > v_new and redeemed_at is null;
    get diagnostics v_dropped = row_count;
    update public.customers
       set stamp_balance = v_new, reward_credits = reward_credits - v_dropped
     where id = p_customer_id;
  end if;

  return jsonb_build_object(
    'stamp_balance', v_new,
    'earned_titles', (select coalesce(jsonb_agg(e.title order by e.earned_at), '[]'::jsonb)
                        from (select title, earned_at from public.customer_rewards
                               where customer_id = p_customer_id
                               order by earned_at desc limit v_earned) e)
  );
end;
$$;

-- Logboek: ook losse cadeaus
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
                            case when v.rewards_earned > 0 then v.rewards_earned || ' beloning(en) verdiend' end,
                            case when v.no_wifi then 'klant geen wifi' end), ''),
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
    union all
    select g.earned_at, 'gift', g.customer_id, trim(c.first_name || ' ' || coalesce(c.last_name, '')),
           1, g.title, s.display_name
      from public.customer_rewards g
      join public.customers c on c.id = g.customer_id
      left join public.staff s on s.id = g.staff_id
     where g.merchant_id = p_merchant_id and g.threshold is null
       and (p_customer_id is null or g.customer_id = p_customer_id)
  ) log
  order by 1 desc
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;

-- ---------------------------------------------------------------------
-- Aantal stempels op de kaart wijzigen. Roep dit aan nadat de beloningen aangepast zijn.
-- ---------------------------------------------------------------------
create or replace function private.set_stamp_goal(p_merchant_id uuid, p_goal integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
begin
  update public.merchants set stamp_goal = p_goal where id = p_merchant_id and stamp_goal <> p_goal;
  if not found then return; end if;
  -- Kaart nu al vol? Dan opnieuw tellen: beloning erbij, overschot naar de volgende kaart.
  for v_row in select id, stamp_balance from public.customers
                where merchant_id = p_merchant_id and stamp_balance >= p_goal for update loop
    update public.customers set stamp_balance = 0 where id = v_row.id;
    perform private.add_stamps(v_row.id, v_row.stamp_balance);
  end loop;
end;
$$;
revoke all on function private.set_stamp_goal(uuid, integer) from public, anon, authenticated;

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
  perform 1 from public.merchants where id = p_merchant_id for update;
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
    if v_row.threshold is null or v_row.threshold not between 1 and 30 then
      raise exception 'Het aantal stempels moet tussen 1 en 30 liggen' using errcode = '22023';
    end if;
    if v_row.threshold = any (v_keep) then
      raise exception 'Er zijn twee beloningen bij % stempels', v_row.threshold using errcode = '22023';
    end if;
    if char_length(coalesce(v_row.title, '')) not between 2 and 80 then
      raise exception 'Beloning: 2 tot 80 tekens' using errcode = '22023';
    end if;
    v_keep := v_keep || v_row.threshold;
  end loop;
  -- De hoogste beloning bepaalt hoeveel stempels er op de kaart staan.
  select max(k) into v_goal from unnest(v_keep) k;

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

  perform private.set_stamp_goal(p_merchant_id, v_goal);
  -- Ook updated_at verandert: zo weet daily-quote dat de kaarten bijgewerkt moeten worden.
  update public.merchants set welcome_gift = v_gift, euro_per_stamp = p_euro_per_stamp where id = p_merchant_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Rune The Baker, gevraagd door Rune op 30 december 2026. Lucky Meat blijft op 10.
-- ---------------------------------------------------------------------
update public.rewards r
   set threshold = 6,
       description = 'Bij 6 stempels krijgt u een brood naar keuze. Uw kaart begint daarna opnieuw; extra stempels tellen mee.'
  from public.merchants m
 where m.id = r.merchant_id and m.slug = 'rune-the-baker' and r.kind = 'stamps' and r.active and r.threshold = 10;
select private.set_stamp_goal(id, 6) from public.merchants where slug = 'rune-the-baker';
