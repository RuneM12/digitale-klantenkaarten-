-- =====================================================================
-- Een correctie geeft ook de beloning (zie 0025)
--
-- * Stempels bijtellen via een correctie telt zoals stempels aan de kassa:
--   passeert de klant een drempel, dan verdient hij die beloning en krijgt hij de melding.
-- * Stempels aftrekken: een beloning van deze kaart die nog niet ingewisseld is en
--   waarvoor de klant niet meer genoeg stempels heeft, vervalt.
-- =====================================================================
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

  if p_delta > 0 then
    select a.rewards_earned into v_earned from private.add_stamps(p_customer_id, p_delta) a;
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
