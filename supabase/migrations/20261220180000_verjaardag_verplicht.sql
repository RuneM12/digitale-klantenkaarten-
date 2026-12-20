-- =====================================================================
-- Verjaardag is verplicht bij registratie (vraag van Rune, 20 dec).
-- Nodig voor de automatische verjaardagsberichten.
-- Enkel nieuwe registraties; bestaande klanten zonder verjaardag blijven geldig.
-- =====================================================================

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
  if p_birthday is null then
    raise exception 'Verjaardag ontbreekt' using errcode = '22023';
  end if;
  if p_birthday > current_date or p_birthday < date '1900-01-01' then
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
