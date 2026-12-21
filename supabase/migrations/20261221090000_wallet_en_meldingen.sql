-- =====================================================================
-- Stap 4: Wallet-kaart (Google) en webmeldingen
--
-- * wallet_passes: welke klant heeft zijn kaart in Google Wallet gezet.
-- * push_subscriptions: gsm's die webmeldingen willen krijgen.
-- * push_vapid: het sleutelpaar voor webmeldingen. De serverfunctie maakt
--   het zelf aan; het komt nooit in de browser of in de code.
-- * merchant_messages: berichten die de zaak naar zijn klanten stuurde.
-- * Trigger: verandert het saldo van een klant met een Wallet-kaart of
--   webmeldingen, dan vraagt de database de serverfunctie wallet-sync om de
--   kaart bij te werken en eventueel een melding te sturen.
--
-- De tabellen met gsm- en sleutelgegevens zijn enkel voor de serverfuncties
-- (service role): RLS aan, geen policies, geen rechten voor de browser.
-- =====================================================================

create table public.wallet_passes (
  customer_id  uuid not null references public.customers (id) on delete cascade,
  merchant_id  uuid not null references public.merchants (id) on delete cascade,
  platform     text not null check (platform in ('google', 'apple')),
  object_id    text not null,
  last_balance integer,
  last_credits integer,
  created_at   timestamptz not null default now(),
  synced_at    timestamptz,
  primary key (customer_id, platform)
);
create index wallet_passes_merchant_idx on public.wallet_passes (merchant_id);
alter table public.wallet_passes enable row level security;
revoke all on public.wallet_passes from anon, authenticated;
grant all on public.wallet_passes to service_role;

create table public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id) on delete cascade,
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  endpoint    text not null unique check (endpoint ~ '^https://'),
  p256dh      text not null,
  auth        text not null,
  created_at  timestamptz not null default now(),
  last_error  text
);
create index push_subscriptions_customer_idx on public.push_subscriptions (customer_id);
create index push_subscriptions_merchant_idx on public.push_subscriptions (merchant_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant all on public.push_subscriptions to service_role;

create table public.push_vapid (
  id          integer primary key default 1 check (id = 1),
  public_key  jsonb not null,
  private_key jsonb not null,
  created_at  timestamptz not null default now()
);
alter table public.push_vapid enable row level security;
revoke all on public.push_vapid from anon, authenticated;
grant all on public.push_vapid to service_role;

create table public.merchant_messages (
  id          uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 60),
  body        text not null check (char_length(body) between 1 and 300),
  staff_id    uuid references public.staff (id) on delete set null,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  sent_wallet integer not null default 0,
  sent_push   integer not null default 0,
  sent_at     timestamptz
);
create index merchant_messages_merchant_idx on public.merchant_messages (merchant_id, created_at desc);
alter table public.merchant_messages enable row level security;
create policy "berichten van eigen zaak lezen" on public.merchant_messages
  for select to authenticated using (private.can_access_merchant(merchant_id));
revoke all on public.merchant_messages from anon, authenticated;
grant select on public.merchant_messages to authenticated;
grant all on public.merchant_messages to service_role;

-- Laatst gemelde stand per klant, zodat elke melding ("beloning!", "bijna") maar één keer vertrekt.
create table public.customer_notify_state (
  customer_id  uuid primary key references public.customers (id) on delete cascade,
  last_balance integer not null,
  last_credits integer not null,
  updated_at   timestamptz not null default now()
);
alter table public.customer_notify_state enable row level security;
revoke all on public.customer_notify_state from anon, authenticated;
grant all on public.customer_notify_state to service_role;

-- Instellingen voor de trigger (adres van de serverfuncties + publieke sleutel).
-- Online ingevuld; lokaal leeg, dan doet de trigger niets.
create table private.app_config (
  key   text primary key,
  value text not null
);
revoke all on private.app_config from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Functies voor de klantenpagina
-- ---------------------------------------------------------------------

-- Gegevens voor de Wallet-kaart van de klant op deze gsm
create or replace function public.customer_wallet_info(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_merchant public.merchants;
  v_customer public.customers;
begin
  select * into v_merchant from public.merchants where slug = lower(p_slug);
  if not found then raise exception 'Onbekende zaak' using errcode = 'P0002'; end if;
  select * into v_customer from public.customers where id = private.my_customer(v_merchant.id);
  if not found then raise exception 'Registreer u eerst' using errcode = 'P0002'; end if;
  return jsonb_build_object('customer_id', v_customer.id, 'merchant_id', v_merchant.id);
end;
$$;
revoke all on function public.customer_wallet_info(text) from public, anon;
grant execute on function public.customer_wallet_info(text) to authenticated;

-- Webmeldingen aan- of uitzetten voor deze gsm
create or replace function public.customer_push_subscribe(p_slug text, p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_merchant_id uuid;
  v_customer_id uuid;
begin
  select id into v_merchant_id from public.merchants where slug = lower(p_slug);
  if not found then raise exception 'Onbekende zaak' using errcode = 'P0002'; end if;
  v_customer_id := private.my_customer(v_merchant_id);
  if v_customer_id is null then raise exception 'Registreer u eerst' using errcode = 'P0002'; end if;
  if coalesce(p_endpoint, '') !~ '^https://' or char_length(p_endpoint) > 1000
     or char_length(coalesce(p_p256dh, '')) not between 20 and 200
     or char_length(coalesce(p_auth, '')) not between 8 and 100 then
    raise exception 'Ongeldige meldingsgegevens' using errcode = '22023';
  end if;
  insert into public.push_subscriptions (customer_id, merchant_id, endpoint, p256dh, auth)
  values (v_customer_id, v_merchant_id, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
     set customer_id = excluded.customer_id, merchant_id = excluded.merchant_id,
         p256dh = excluded.p256dh, auth = excluded.auth, last_error = null;
  insert into public.customer_notify_state (customer_id, last_balance, last_credits)
  select id, stamp_balance, reward_credits from public.customers where id = v_customer_id
  on conflict (customer_id) do nothing;
end;
$$;
revoke all on function public.customer_push_subscribe(text, text, text, text) from public, anon;
grant execute on function public.customer_push_subscribe(text, text, text, text) to authenticated;

create or replace function public.customer_push_unsubscribe(p_endpoint text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_subscriptions s
   using public.customers c
   where s.endpoint = p_endpoint and c.id = s.customer_id and c.auth_user_id = auth.uid();
$$;
revoke all on function public.customer_push_unsubscribe(text) from public, anon;
grant execute on function public.customer_push_unsubscribe(text) to authenticated;

-- ---------------------------------------------------------------------
-- Functies voor de zaak
-- ---------------------------------------------------------------------

-- Hoeveel klanten kan de zaak bereiken met een bericht?
create or replace function public.message_reach(p_merchant_id uuid, p_staff_token text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.acting_staff(p_merchant_id, p_staff_token, true);
  return jsonb_build_object(
    'wallet', (select count(*) from public.wallet_passes where merchant_id = p_merchant_id),
    'push', (select count(distinct customer_id) from public.push_subscriptions where merchant_id = p_merchant_id),
    'sent_today', exists (select 1 from public.merchant_messages
                           where merchant_id = p_merchant_id and created_at > now() - interval '20 hours')
  );
end;
$$;
revoke all on function public.message_reach(uuid, text) from public, anon;
grant execute on function public.message_reach(uuid, text) to authenticated, service_role;

-- Een bericht klaarzetten. Max 1 per dag (zie plan: max 1 aanbieding per klant per dag,
-- en Google laat per kaart maar enkele meldingen per dag toe). Het versturen zelf doet
-- de serverfunctie send-message.
create or replace function public.create_merchant_message(
  p_merchant_id uuid, p_title text, p_body text, p_staff_token text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff uuid;
  v_id    uuid;
begin
  v_staff := private.acting_staff(p_merchant_id, p_staff_token, true);
  if char_length(trim(coalesce(p_title, ''))) not between 1 and 60 then
    raise exception 'Geef een titel van max. 60 tekens' using errcode = '22023';
  end if;
  if char_length(trim(coalesce(p_body, ''))) not between 1 and 300 then
    raise exception 'Geef een bericht van max. 300 tekens' using errcode = '22023';
  end if;
  if exists (select 1 from public.merchant_messages
              where merchant_id = p_merchant_id and created_at > now() - interval '20 hours') then
    raise exception 'U stuurde vandaag al een bericht. Probeer het morgen opnieuw.' using errcode = 'P0001', hint = 'daily_limit';
  end if;
  insert into public.merchant_messages (merchant_id, title, body, staff_id, created_by)
  values (p_merchant_id, trim(p_title), trim(p_body), v_staff, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.create_merchant_message(uuid, text, text, text) from public, anon;
grant execute on function public.create_merchant_message(uuid, text, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- Trigger: Wallet-kaart bijwerken als het saldo verandert
-- ---------------------------------------------------------------------
do $$
begin
  create extension if not exists pg_net;
exception when others then
  raise notice 'pg_net niet beschikbaar (lokaal): Wallet-sync via trigger staat uit';
end;
$$;

create or replace function private.queue_wallet_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_key text;
begin
  if (new.stamp_balance, new.reward_credits) is not distinct from (old.stamp_balance, old.reward_credits) then
    return new;
  end if;
  if not exists (select 1 from public.wallet_passes where customer_id = new.id)
     and not exists (select 1 from public.push_subscriptions where customer_id = new.id) then
    return new;
  end if;
  select value into v_url from private.app_config where key = 'functions_url';
  select value into v_key from private.app_config where key = 'anon_key';
  if v_url is null or v_key is null or to_regproc('net.http_post') is null then
    return new;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using v_url || '/wallet-sync',
          jsonb_build_object('customer_id', new.id),
          jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key, 'apikey', v_key);
  return new;
exception when others then
  -- Een probleem met de Wallet mag nooit het stempelen zelf tegenhouden.
  raise warning 'wallet-sync niet ingepland: %', sqlerrm;
  return new;
end;
$$;

create trigger customers_wallet_sync
  after update of stamp_balance, reward_credits on public.customers
  for each row execute function private.queue_wallet_sync();
