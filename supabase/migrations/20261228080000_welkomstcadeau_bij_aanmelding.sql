-- =====================================================================
-- Welkomstcadeau bij het aanmelden (vraag van Rune, 28 december 2026).
-- Vroeger pas bij de eerste Wallet-kaart; nu krijgt elke nieuwe klant
-- het tegoed zodra zijn klantenkaart gemaakt wordt (zie 0013).
-- Bestaande klanten veranderen niet.
-- =====================================================================

drop trigger wallet_passes_welcome_gift on public.wallet_passes;

create or replace function private.grant_welcome_gift()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select m.welcome_gift into new.welcome_gift from public.merchants m where m.id = new.merchant_id;
  return new;
end;
$$;
revoke all on function private.grant_welcome_gift() from public;

create trigger customers_welcome_gift
  before insert on public.customers
  for each row execute function private.grant_welcome_gift();

comment on column public.merchants.welcome_gift is 'Cadeau bij de eerste aankoop na het aanmelden. Leeg = geen cadeau.';
