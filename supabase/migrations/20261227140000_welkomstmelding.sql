-- =====================================================================
-- Welkomstmelding via de Wallet-kaart (zie 0015) en nieuwe tekst welkomstmail
--
-- * merchant_welcome_push: titel en tekst per zaak, standaard uit. Enkel de
--   platformbeheerder zet ze aan of uit (admin_set_welcome_push).
-- * welcome_pushes: wie de melding kreeg, zodat ze maar één keer vertrekt.
-- * claim_welcome_push: voor de serverfuncties wallet-welcome en apple-wallet.
-- =====================================================================

create table public.merchant_welcome_push (
  merchant_id uuid primary key references public.merchants (id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 60),
  body        text not null check (char_length(body) between 1 and 300),
  -- null = uit. Klanten met een kaart van vóór dit moment krijgen geen melding meer.
  enabled_at  timestamptz
);
alter table public.merchant_welcome_push enable row level security;
create policy "welkomstmelding: beheerder leest" on public.merchant_welcome_push
  for select to authenticated using ((select private.is_platform_admin()));
revoke all on public.merchant_welcome_push from anon, authenticated;
grant select on public.merchant_welcome_push to authenticated;
grant all on public.merchant_welcome_push to service_role;

create table public.welcome_pushes (
  customer_id uuid primary key references public.customers (id) on delete cascade,
  platform    text not null check (platform in ('google', 'apple')),
  claimed_at  timestamptz not null default now()
);
alter table public.welcome_pushes enable row level security;
revoke all on public.welcome_pushes from anon, authenticated;
grant all on public.welcome_pushes to service_role;

create or replace function public.admin_set_welcome_push(p_merchant_id uuid, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_platform_admin() then
    raise exception 'Enkel voor de beheerder met tweestapsverificatie' using errcode = '42501';
  end if;
  update public.merchant_welcome_push
     set enabled_at = case when p_enabled then coalesce(enabled_at, now()) end
   where merchant_id = p_merchant_id;
  if not found then raise exception 'Deze zaak heeft nog geen welkomstmelding' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.admin_set_welcome_push(uuid, boolean) from public, anon;
grant execute on function public.admin_set_welcome_push(uuid, boolean) to authenticated;

-- Null als er niets te versturen is: optie uit, geen kaart op dit platform, een kaart
-- van vóór het aanzetten, of al verstuurd (ook via het andere platform).
create or replace function public.claim_welcome_push(p_customer_id uuid, p_platform text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_push jsonb;
begin
  select jsonb_build_object('title', w.title, 'body', w.body, 'object_id', p.object_id)
    into v_push
    from public.wallet_passes p
    join public.merchant_welcome_push w on w.merchant_id = p.merchant_id
   where p.customer_id = p_customer_id and p.platform = p_platform and w.enabled_at is not null
     and (select min(a.created_at) from public.wallet_passes a where a.customer_id = p_customer_id) >= w.enabled_at;
  if not found then return null; end if;

  insert into public.welcome_pushes (customer_id, platform) values (p_customer_id, p_platform)
  on conflict (customer_id) do nothing;
  if not found then return null; end if;
  return v_push;
end;
$$;
revoke all on function public.claim_welcome_push(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_welcome_push(uuid, text) to service_role;

-- ---------------------------------------------------------------------
-- Lucky Meat: melding (nog uit) en de nieuwe tekst van de welkomstmail
-- ---------------------------------------------------------------------
insert into public.merchant_welcome_push (merchant_id, title, body)
select id, 'Welkom!', 'Doe een aankoop en krijg een gratis entrecôte burger.'
  from public.merchants where slug = 'lucky-meat';

update public.merchant_welcome_mail w
   set subject = 'Welkom bij {{zaak}}, {{voornaam}}!',
       body =
$mail$Hallo {{voornaam}},

Bedankt voor je aanmelding bij {{zaak}}! Je digitale klantenkaart is actief en je zit vanaf nu in ons loyaliteitsprogramma.

**Hoe werkt het?**
- Bij elke aankoop krijg je punten op je klantenkaart
- Je punten zie je altijd op je Wallet-kaart op je gsm
- Spaar punten en wissel ze in voor kortingen en gratis producten

**Wat zit erin voor jou?**
- Extra kortingen op speciale dagen en je verjaardag
- Als eerste op de hoogte van nieuwe producten en acties
- Beloningen sparen via je digitale klantenkaart

**En om het te vieren:** bij je eerste aankoop met je digitale klantenkaart krijg je een gratis entrecôte burger cadeau! Toon gewoon je klantenkaart aan de kassa.

Tot snel bij {{zaak}}!$mail$
  from public.merchants m
 where m.id = w.merchant_id and m.slug = 'lucky-meat';
