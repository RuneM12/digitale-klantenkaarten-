-- Volgnummer bij een stempelaanvraag.
-- De klant ziet het nummer groot op zijn gsm, de kassa ziet hetzelfde nummer naast de naam.
-- Zo keurt de handelaar zeker de juiste klant goed, ook bij twee klanten met dezelfde naam.
-- Nummers 1 tot 99 per zaak, opnieuw vanaf 1 elke dag (Belgische tijd).

alter table public.scan_requests add column number smallint check (number between 1 and 99);

create or replace function private.set_request_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last smallint;
  v_try  smallint;
begin
  -- Eén aanvraag tegelijk per zaak, zodat twee klanten nooit hetzelfde nummer krijgen.
  perform pg_advisory_xact_lock(hashtextextended('volgnummer:' || new.merchant_id::text, 0));
  select number into v_last from public.scan_requests
   where merchant_id = new.merchant_id
     and created_at >= (date_trunc('day', now() at time zone 'Europe/Brussels') at time zone 'Europe/Brussels')
   order by created_at desc limit 1;
  v_try := coalesce(v_last, 0) % 99 + 1;
  -- Na 99 opnieuw van voren af: sla nummers over die nog open staan.
  for i in 1..99 loop
    exit when not exists (
      select 1 from public.scan_requests
       where merchant_id = new.merchant_id and status = 'pending' and number = v_try
         and created_at > now() - interval '10 minutes');
    v_try := v_try % 99 + 1;
  end loop;
  new.number := v_try;
  return new;
end;
$$;
revoke all on function private.set_request_number() from public;

create trigger scan_requests_number
  before insert on public.scan_requests
  for each row execute function private.set_request_number();

-- Klantenpagina: ook het nummer van de open aanvraag meegeven.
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
