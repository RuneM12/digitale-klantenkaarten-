-- =====================================================================
-- Welkomstmail per zaak (zie 0012)
--
-- * merchant_welcome_mail: tekst per zaak, standaard uit. Enkel de
--   platformbeheerder zet ze aan of uit (admin_set_welcome_mail).
-- * welcome_mails: wie de mail kreeg, zodat ze maar één keer vertrekt.
-- * Trigger: tikt een klant op "Toevoegen aan Wallet", dan roept de database
--   de serverfunctie welcome-mail aan. Die verstuurt via Resend.
-- =====================================================================

create table public.merchant_welcome_mail (
  merchant_id uuid primary key references public.merchants (id) on delete cascade,
  subject     text not null check (char_length(subject) between 1 and 150),
  body        text not null check (char_length(body) between 1 and 5000),
  reply_to    text check (reply_to ~ '^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$'),
  -- null = uit. Klanten met een kaart van vóór dit moment krijgen geen welkomstmail meer.
  enabled_at  timestamptz
);
comment on table public.merchant_welcome_mail is
  'Tekst van de welkomstmail. Invulvelden: {{voornaam}} en {{zaak}}. Opmaak: **vet**, regels met "- " en lege regels.';
alter table public.merchant_welcome_mail enable row level security;
create policy "welkomstmail: beheerder leest" on public.merchant_welcome_mail
  for select to authenticated using ((select private.is_platform_admin()));
revoke all on public.merchant_welcome_mail from anon, authenticated;
grant select on public.merchant_welcome_mail to authenticated;
grant all on public.merchant_welcome_mail to service_role;

create table public.welcome_mails (
  customer_id uuid primary key references public.customers (id) on delete cascade,
  claimed_at  timestamptz not null default now(),
  sent_at     timestamptz,
  resend_id   text,
  last_error  text
);
alter table public.welcome_mails enable row level security;
revoke all on public.welcome_mails from anon, authenticated;
grant all on public.welcome_mails to service_role;

create or replace function public.admin_set_welcome_mail(p_merchant_id uuid, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_platform_admin() then
    raise exception 'Enkel voor de beheerder met tweestapsverificatie' using errcode = '42501';
  end if;
  update public.merchant_welcome_mail
     set enabled_at = case when p_enabled then coalesce(enabled_at, now()) end
   where merchant_id = p_merchant_id;
  if not found then raise exception 'Deze zaak heeft nog geen welkomsttekst' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.admin_set_welcome_mail(uuid, boolean) from public, anon;
grant execute on function public.admin_set_welcome_mail(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- Functie voor de serverfunctie welcome-mail
-- ---------------------------------------------------------------------
-- Null als er niets te versturen is: optie uit, geen e-mailadres, geen Wallet-kaart,
-- al verstuurd, of een andere oproep is ermee bezig. Een mislukte poging mag na
-- 10 minuten opnieuw.
create or replace function public.claim_welcome_mail(p_customer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mail jsonb;
begin
  select jsonb_build_object(
           'email', c.email, 'first_name', c.first_name,
           'merchant_name', m.name, 'branding', m.branding,
           'subject', w.subject, 'body', w.body, 'reply_to', w.reply_to)
    into v_mail
    from public.customers c
    join public.merchants m on m.id = c.merchant_id
    join public.merchant_welcome_mail w on w.merchant_id = m.id
   where c.id = p_customer_id and c.email is not null and w.enabled_at is not null
     and (select min(p.created_at) from public.wallet_passes p where p.customer_id = c.id) >= w.enabled_at;
  if not found then return null; end if;

  insert into public.welcome_mails as wm (customer_id) values (p_customer_id)
  on conflict (customer_id) do update set claimed_at = now()
   where wm.sent_at is null and wm.claimed_at < now() - interval '10 minutes';
  if not found then return null; end if;
  return v_mail;
end;
$$;
revoke all on function public.claim_welcome_mail(uuid) from public, anon, authenticated;
grant execute on function public.claim_welcome_mail(uuid) to service_role;

-- ---------------------------------------------------------------------
-- Trigger: mail inplannen bij een nieuwe Wallet-kaart
-- ---------------------------------------------------------------------
create or replace function private.queue_welcome_mail()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_key text;
begin
  if not exists (select 1 from public.merchant_welcome_mail
                  where merchant_id = new.merchant_id and enabled_at is not null) then
    return new;
  end if;
  select value into v_url from private.app_config where key = 'functions_url';
  select value into v_key from private.app_config where key = 'anon_key';
  if v_url is null or v_key is null or to_regproc('net.http_post') is null then
    return new;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using v_url || '/welcome-mail',
          jsonb_build_object('customer_id', new.customer_id),
          jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key, 'apikey', v_key);
  return new;
exception when others then
  -- Een probleem met de mail mag nooit de Wallet-kaart zelf tegenhouden.
  raise warning 'welcome-mail niet ingepland: %', sqlerrm;
  return new;
end;
$$;
revoke all on function private.queue_welcome_mail() from public;

create trigger wallet_passes_welcome_mail
  after insert on public.wallet_passes
  for each row execute function private.queue_welcome_mail();

-- ---------------------------------------------------------------------
-- Tekst voor Lucky Meat, goedgekeurd door Rune op 27 december 2026. Nog uit.
-- ---------------------------------------------------------------------
insert into public.merchant_welcome_mail (merchant_id, subject, body)
select id, 'Welkom bij {{zaak}}, {{voornaam}}!',
$mail$Hallo {{voornaam}},

Bedankt voor je aanmelding bij {{zaak}}! Vanaf nu zit je in ons loyaliteitsprogramma en geniet je van leuke voordelen.

**Wat zit erin voor jou?**
- Extra kortingen op speciale dagen en je verjaardag
- Als eerste op de hoogte van nieuwe producten en acties
- Beloningen sparen via je digitale klantenkaart

**En om het te vieren:** bij je eerste aankoop met je digitale klantenkaart krijg je een gratis entrecôte burger cadeau!

Tot snel bij {{zaak}}!$mail$
  from public.merchants where slug = 'lucky-meat';
