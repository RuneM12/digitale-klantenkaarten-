-- =====================================================================
-- Melding aan de zaak bij elke nieuwe stempelaanvraag (zie 0010)
--
-- * merchants.request_push: optie per zaak, standaard uit. Enkel de
--   platformbeheerder zet ze aan of uit (admin_set_request_push).
-- * merchant_push_subscriptions: toestellen (kassacomputer, gsm van de
--   zaakvoerder) die een melding willen bij een nieuwe aanvraag.
-- * Trigger: een nieuwe aanvraag roept de serverfunctie request-push aan.
-- * claim_request_push: geeft per aanvraag maar één keer de gegevens voor
--   de melding, enkel voor de serverfunctie.
--
-- Toestel- en sleutelgegevens zijn enkel voor de serverfuncties:
-- RLS aan, geen policies, geen rechten voor de browser.
-- =====================================================================

-- De browser krijgt geen update-recht op deze kolom: wijzigen kan enkel via de functie hieronder.
alter table public.merchants add column request_push boolean not null default false;
comment on column public.merchants.request_push is 'Mag de zaak meldingen krijgen bij een nieuwe aanvraag? Enkel de platformbeheerder wijzigt dit.';

create or replace function public.admin_set_request_push(p_merchant_id uuid, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_platform_admin() then
    raise exception 'Enkel voor de beheerder met tweestapsverificatie' using errcode = '42501';
  end if;
  update public.merchants set request_push = coalesce(p_enabled, false) where id = p_merchant_id;
  if not found then raise exception 'Onbekende zaak' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.admin_set_request_push(uuid, boolean) from public, anon;
grant execute on function public.admin_set_request_push(uuid, boolean) to authenticated;

create table public.merchant_push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  endpoint    text not null check (endpoint ~ '^https://'),
  p256dh      text not null,
  auth        text not null,
  created_at  timestamptz not null default now(),
  last_error  text,
  unique (merchant_id, endpoint)
);
create index merchant_push_subscriptions_user_idx on public.merchant_push_subscriptions (user_id);
create index merchant_push_subscriptions_endpoint_idx on public.merchant_push_subscriptions (endpoint);
alter table public.merchant_push_subscriptions enable row level security;
revoke all on public.merchant_push_subscriptions from anon, authenticated;
grant all on public.merchant_push_subscriptions to service_role;

alter table public.scan_requests add column notified_at timestamptz;
comment on column public.scan_requests.notified_at is 'Wanneer de zaak een melding kreeg. Zo vertrekt elke melding maar één keer.';

-- ---------------------------------------------------------------------
-- Functies voor de zaak
-- ---------------------------------------------------------------------
create or replace function public.merchant_push_subscribe(
  p_merchant_id uuid, p_endpoint text, p_p256dh text, p_auth text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.can_access_merchant(p_merchant_id) then
    raise exception 'Geen toegang' using errcode = '42501';
  end if;
  if not exists (select 1 from public.merchants where id = p_merchant_id and request_push) then
    raise exception 'Meldingen staan niet aan voor deze zaak' using errcode = '42501';
  end if;
  if coalesce(p_endpoint, '') !~ '^https://' or char_length(p_endpoint) > 1000
     or char_length(coalesce(p_p256dh, '')) not between 20 and 200
     or char_length(coalesce(p_auth, '')) not between 8 and 100 then
    raise exception 'Ongeldige meldingsgegevens' using errcode = '22023';
  end if;
  insert into public.merchant_push_subscriptions (merchant_id, user_id, endpoint, p256dh, auth)
  values (p_merchant_id, auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (merchant_id, endpoint) do update
     set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, last_error = null;
end;
$$;
revoke all on function public.merchant_push_subscribe(uuid, text, text, text) from public, anon;
grant execute on function public.merchant_push_subscribe(uuid, text, text, text) to authenticated;

-- Staan de meldingen van deze zaak aan op dit toestel?
create or replace function public.merchant_push_status(p_merchant_id uuid, p_endpoint text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.merchant_push_subscriptions
     where merchant_id = p_merchant_id and endpoint = p_endpoint and user_id = auth.uid());
$$;
revoke all on function public.merchant_push_status(uuid, text) from public, anon;
grant execute on function public.merchant_push_status(uuid, text) to authenticated;

-- Uitzetten voor één zaak, of (zonder zaak, bij afmelden) voor alle zaken op dit toestel
create or replace function public.merchant_push_unsubscribe(p_endpoint text, p_merchant_id uuid default null)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.merchant_push_subscriptions
   where endpoint = p_endpoint and user_id = auth.uid()
     and (p_merchant_id is null or merchant_id = p_merchant_id);
$$;
revoke all on function public.merchant_push_unsubscribe(text, uuid) from public, anon;
grant execute on function public.merchant_push_unsubscribe(text, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Functie voor de serverfunctie request-push
-- ---------------------------------------------------------------------
-- Null als er niets te melden is: optie uit, al gemeld, al behandeld of verlopen.
-- Wie geen toegang meer heeft tot de zaak, krijgt ook geen melding meer.
create or replace function public.claim_request_push(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.scan_requests;
begin
  update public.scan_requests set notified_at = now()
   where id = p_request_id and notified_at is null and status = 'pending'
     and created_at > now() - interval '10 minutes'
     and exists (select 1 from public.merchants m where m.id = merchant_id and m.request_push)
  returning * into v_request;
  if not found then return null; end if;

  return (
    select jsonb_build_object(
      'merchant_name', m.name, 'merchant_slug', m.slug,
      'first_name', c.first_name, 'number', v_request.number,
      'subscriptions', coalesce((
        select jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
          from public.merchant_push_subscriptions s
         where s.merchant_id = m.id
           and (exists (select 1 from public.merchant_members mm where mm.merchant_id = m.id and mm.user_id = s.user_id)
                or exists (select 1 from public.platform_admins pa where pa.user_id = s.user_id))), '[]'::jsonb))
      from public.merchants m, public.customers c
     where m.id = v_request.merchant_id and c.id = v_request.customer_id);
end;
$$;
revoke all on function public.claim_request_push(uuid) from public, anon, authenticated;
grant execute on function public.claim_request_push(uuid) to service_role;

-- ---------------------------------------------------------------------
-- Trigger: melding inplannen bij een nieuwe aanvraag
-- ---------------------------------------------------------------------
create or replace function private.queue_request_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_key text;
begin
  if new.status <> 'pending'
     or not exists (select 1 from public.merchants where id = new.merchant_id and request_push)
     or not exists (select 1 from public.merchant_push_subscriptions where merchant_id = new.merchant_id) then
    return new;
  end if;
  select value into v_url from private.app_config where key = 'functions_url';
  select value into v_key from private.app_config where key = 'anon_key';
  if v_url is null or v_key is null or to_regproc('net.http_post') is null then
    return new;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using v_url || '/request-push',
          jsonb_build_object('request_id', new.id),
          jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key, 'apikey', v_key);
  return new;
exception when others then
  -- Een probleem met de melding mag nooit de aanvraag zelf tegenhouden.
  raise warning 'request-push niet ingepland: %', sqlerrm;
  return new;
end;
$$;
revoke all on function private.queue_request_push() from public;

create trigger scan_requests_push
  after insert on public.scan_requests
  for each row execute function private.queue_request_push();
