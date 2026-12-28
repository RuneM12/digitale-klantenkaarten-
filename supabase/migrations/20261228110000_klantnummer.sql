-- Klantnummer op de Wallet-kaart (zie docs/decisions/0022).
-- De klant toont zijn kaart, de kassa tikt het nummer in of scant de code. De gsm van de klant heeft daar
-- geen internet voor nodig.
-- Zes willekeurige cijfers per zaak: kort genoeg om in te tikken, en niet af te leiden uit een ander nummer.

alter table public.customers add column card_number text;

create or replace function private.set_card_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Het nummer staat op de kaart van de klant en verandert dus nooit meer.
  if tg_op = 'UPDATE' and old.card_number is not null then
    new.card_number := old.card_number;
    return new;
  end if;
  -- Eén klant tegelijk per zaak, zodat twee klanten nooit hetzelfde nummer krijgen.
  perform pg_advisory_xact_lock(hashtextextended('klantnummer:' || new.merchant_id::text, 0));
  for i in 1..200 loop
    new.card_number := (100000 + floor(random() * 900000))::int::text;
    exit when not exists (
      select 1 from public.customers where merchant_id = new.merchant_id and card_number = new.card_number);
  end loop;
  return new;
end;
$$;
revoke all on function private.set_card_number() from public;

create trigger customers_card_number
  before insert or update of card_number on public.customers
  for each row execute function private.set_card_number();

-- Bestaande klanten: één voor één, zodat elke klant de vorige nummers ziet.
do $$
declare
  v_id uuid;
begin
  for v_id in select id from public.customers where card_number is null loop
    update public.customers set card_number = '' where id = v_id;
  end loop;
end;
$$;

alter table public.customers alter column card_number set not null;
alter table public.customers add constraint customers_card_number_check check (card_number ~ '^[1-9][0-9]{5}$');
create unique index customers_card_number_idx on public.customers (merchant_id, card_number);

comment on column public.customers.card_number is 'Klantnummer op de Wallet-kaart (6 cijfers, uniek per zaak, wordt automatisch gekozen).';
