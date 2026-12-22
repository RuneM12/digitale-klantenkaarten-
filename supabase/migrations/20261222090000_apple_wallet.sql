-- =====================================================================
-- Apple Wallet-kaart
--
-- * apple_wallet_config: Team ID, Pass Type ID, het sleutelpaar en het
--   certificaat van Apple, en de APNs-sleutel voor updates. De serverfunctie
--   maakt het sleutelpaar zelf aan; niemand hoeft een sleutel over te typen.
--   Enkel voor de serverfuncties (service role).
-- * apple_registrations: iPhones die een kaart bewaarden en updates willen.
-- * wallet_passes krijgt per Apple-kaart een geheim token (Apple stuurt dat
--   mee bij elke vraag) en het laatste bericht van de zaak.
-- =====================================================================

create table public.apple_wallet_config (
  id               integer primary key default 1 check (id = 1),
  team_id          text check (team_id ~ '^[A-Z0-9]{10}$'),
  pass_type_id     text check (pass_type_id ~ '^pass\.[A-Za-z0-9.-]+$'),
  private_key_pem  text,
  csr_pem          text,
  cert_pem         text,
  cert_expires_at  timestamptz,
  apns_key_id      text check (apns_key_id ~ '^[A-Z0-9]{10}$'),
  apns_key_p8      text,
  updated_at       timestamptz not null default now()
);
alter table public.apple_wallet_config enable row level security;
revoke all on public.apple_wallet_config from anon, authenticated;
grant all on public.apple_wallet_config to service_role;

alter table public.wallet_passes
  add column auth_token text,
  add column last_message text,
  add column last_message_at timestamptz;

create table public.apple_registrations (
  device_id   text not null check (char_length(device_id) between 1 and 200),
  customer_id uuid not null references public.customers (id) on delete cascade,
  push_token  text not null check (char_length(push_token) between 1 and 400),
  created_at  timestamptz not null default now(),
  primary key (device_id, customer_id)
);
create index apple_registrations_customer_idx on public.apple_registrations (customer_id);
alter table public.apple_registrations enable row level security;
revoke all on public.apple_registrations from anon, authenticated;
grant all on public.apple_registrations to service_role;

-- Mag de klantenpagina de knop "Toevoegen aan Apple Wallet" tonen?
create or replace function public.apple_wallet_ready()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.apple_wallet_config
     where team_id is not null and pass_type_id is not null
       and cert_pem is not null and private_key_pem is not null
       and (cert_expires_at is null or cert_expires_at > now())
  );
$$;
revoke all on function public.apple_wallet_ready() from public;
grant execute on function public.apple_wallet_ready() to anon, authenticated;
