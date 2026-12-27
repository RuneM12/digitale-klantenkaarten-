-- =====================================================================
-- Welkomstcadeau aan de kassa (zie 0013)
--
-- * merchants.welcome_gift: naam van het cadeau, leeg = geen cadeau.
-- * customers.welcome_gift: het cadeau dat deze klant nog tegoed heeft.
--   Komt erbij met zijn eerste Wallet-kaart, verdwijnt als de kassa het geeft.
-- * give_welcome_gift: de kassa geeft het cadeau; het komt in het logboek.
-- =====================================================================

-- De browser krijgt geen wijzigingsrecht op deze kolommen.
alter table public.merchants add column welcome_gift text check (char_length(welcome_gift) between 2 and 80);
comment on column public.merchants.welcome_gift is 'Cadeau bij de eerste aankoop met een Wallet-kaart. Leeg = geen cadeau.';
alter table public.customers add column welcome_gift text;
comment on column public.customers.welcome_gift is 'Welkomstcadeau dat de klant nog tegoed heeft. Leeg = geen, of al gekregen.';

create or replace function private.grant_welcome_gift()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Enkel bij de eerste kaart: Google én Apple geeft geen twee cadeaus.
  if not exists (select 1 from public.wallet_passes
                  where customer_id = new.customer_id and platform <> new.platform) then
    update public.customers c set welcome_gift = m.welcome_gift
      from public.merchants m
     where c.id = new.customer_id and m.id = c.merchant_id and m.welcome_gift is not null;
  end if;
  return new;
end;
$$;
revoke all on function private.grant_welcome_gift() from public;

create trigger wallet_passes_welcome_gift
  after insert on public.wallet_passes
  for each row execute function private.grant_welcome_gift();

create or replace function public.give_welcome_gift(p_customer_id uuid, p_staff_token text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer public.customers;
  v_staff    uuid;
begin
  select * into v_customer from public.customers where id = p_customer_id for update;
  if not found or not private.can_access_merchant(v_customer.merchant_id) then
    raise exception 'Onbekende klant' using errcode = 'P0002';
  end if;
  v_staff := private.acting_staff(v_customer.merchant_id, p_staff_token);
  if v_customer.welcome_gift is null then
    raise exception 'Deze klant heeft geen welkomstcadeau tegoed' using errcode = 'P0001', hint = 'no_gift';
  end if;

  update public.customers set welcome_gift = null where id = p_customer_id;
  insert into public.redemptions (merchant_id, customer_id, reward_title, staff_id, created_by)
  values (v_customer.merchant_id, p_customer_id, v_customer.welcome_gift, v_staff, auth.uid());
  return jsonb_build_object('gift', v_customer.welcome_gift);
end;
$$;
revoke all on function public.give_welcome_gift(uuid, text) from public, anon;
grant execute on function public.give_welcome_gift(uuid, text) to authenticated;

update public.merchants set welcome_gift = 'Gratis entrecôte burger' where slug = 'lucky-meat';
