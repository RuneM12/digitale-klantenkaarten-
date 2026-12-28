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

-- ---------------------------------------------------------------------
-- Verjaardag zonder geboortejaar (vraag van Rune, 28 december 2026):
-- enkel dag en maand zijn nodig. De kolom blijft een datum met 2000 als
-- vast jaar (schrikkeljaar, dus 29 februari kan). De database dwingt dit
-- af, zodat een geboortejaar nooit bewaard wordt. Bestaande rijen
-- veranderen hier niet.
-- ---------------------------------------------------------------------
create or replace function private.birthday_without_year()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.birthday is not null then
    new.birthday := make_date(2000, extract(month from new.birthday)::int, extract(day from new.birthday)::int);
  end if;
  return new;
end;
$$;
revoke all on function private.birthday_without_year() from public;

create trigger customers_birthday_without_year
  before insert or update of birthday on public.customers
  for each row execute function private.birthday_without_year();

comment on column public.customers.birthday is 'Enkel dag en maand; het jaar is altijd 2000 en betekent niets.';
