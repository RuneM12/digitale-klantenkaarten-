-- =====================================================================
-- Klantenpagina per zaak instelbaar (enkel platformbeheerder)
--
-- * merchants.customer_page: omslagfoto, knoppen (volgorde, aan/uit, tekst),
--   menulink en wifi. Leeg ({}) = de standaardknoppen.
--   Logo, slogan en reviewlink blijven in merchants.branding: die staan ook op
--   de Wallet-kaart. Het scherm Klantenpagina past beide samen aan.
-- * feedback: anonieme berichten. Er wordt niets over de klant bewaard, en
--   enkel de datum (geen uur), zodat een bericht niet aan een bezoek te linken is.
-- =====================================================================

alter table public.merchants
  add column customer_page jsonb not null default '{}'::jsonb check (jsonb_typeof(customer_page) = 'object');
comment on column public.merchants.customer_page is
  'Klantenpagina: {"cover_url","menu_url","wifi_ssid","wifi_password","buttons":[{"key","on","label"}]}. Enkel via admin_set_customer_page.';

-- Staat een knop aan? Zonder instellingen staan alle knoppen aan.
create or replace function private.page_button_on(p_page jsonb, p_key text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    (select (b ->> 'on')::boolean from jsonb_array_elements(coalesce(p_page -> 'buttons', '[]'::jsonb)) b
      where b ->> 'key' = p_key),
    true);
$$;
revoke all on function private.page_button_on(jsonb, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Publieke info: nu ook de klantenpagina. Staat de wifiknop uit, dan gaan
-- de wifigegevens ook niet naar de browser van de klant.
-- ---------------------------------------------------------------------
create or replace function public.public_merchant(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', m.id, 'slug', m.slug, 'name', m.name, 'branding', m.branding,
    'customer_page', case when private.page_button_on(m.customer_page, 'wifi') then m.customer_page
                          else m.customer_page - 'wifi_ssid' - 'wifi_password' end,
    'loyalty_mode', m.loyalty_mode, 'stamp_goal', m.stamp_goal, 'is_demo', m.is_demo,
    'reward_title', (select r.title from public.rewards r
                      where r.merchant_id = m.id and r.kind = 'stamps' and r.active
                      order by r.threshold limit 1)
  )
  from public.merchants m where m.slug = lower(p_slug);
$$;

-- ---------------------------------------------------------------------
-- Instellingen bewaren.
-- p_shared: logo_url, tagline en review_url (gedeeld met de huisstijl).
-- ---------------------------------------------------------------------
create or replace function public.admin_set_customer_page(
  p_merchant_id uuid,
  p_page jsonb,
  p_shared jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_keys     constant text[] := array['sparen', 'menu', 'wifi', 'feedback', 'review'];
  v_branding jsonb;
  v_new      jsonb := '{}'::jsonb;
  v_buttons  jsonb := '[]'::jsonb;
  v_seen     text[] := '{}';
  v_button   jsonb;
  v_key      text;
  v_val      text;
begin
  if not private.is_platform_admin() then
    raise exception 'Enkel voor de platformbeheerder, na tweestapsverificatie' using errcode = '42501';
  end if;
  select branding into v_branding from public.merchants where id = p_merchant_id for update;
  if not found then raise exception 'Zaak niet gevonden' using errcode = 'P0002'; end if;
  if jsonb_typeof(p_page) is distinct from 'object' or jsonb_typeof(p_page -> 'buttons') is distinct from 'array'
     or jsonb_typeof(p_shared) is distinct from 'object' then
    raise exception 'Ongeldige instellingen' using errcode = '22023';
  end if;

  -- Omslagfoto: enkel uit onze eigen opslag
  v_val := nullif(trim(p_page ->> 'cover_url'), '');
  if v_val is not null then
    if v_val !~ '^https://[a-z0-9.-]+/storage/v1/object/public/logos/[A-Za-z0-9._/-]+$'
       and v_val !~ '^http://(127\.0\.0\.1|localhost)(:[0-9]+)?/storage/v1/object/public/logos/[A-Za-z0-9._/-]+$' then
      raise exception 'De omslagfoto moet via het beheer opgeladen worden' using errcode = '22023';
    end if;
    v_new := v_new || jsonb_build_object('cover_url', v_val);
  end if;

  v_val := nullif(trim(p_page ->> 'menu_url'), '');
  if v_val is not null then
    if v_val !~ '^https://[^[:space:]<>"]{3,}$' or char_length(v_val) > 300 then
      raise exception 'De link naar het menu moet beginnen met https:// (max. 300 tekens)' using errcode = '22023';
    end if;
    v_new := v_new || jsonb_build_object('menu_url', v_val);
  end if;

  v_val := nullif(trim(p_page ->> 'wifi_ssid'), '');
  if v_val is not null then
    if char_length(v_val) > 32 then raise exception 'Naam van het wifinetwerk: max. 32 tekens' using errcode = '22023'; end if;
    v_new := v_new || jsonb_build_object('wifi_ssid', v_val);
  end if;
  v_val := nullif(p_page ->> 'wifi_password', '');
  if v_val is not null then
    if char_length(v_val) > 63 then raise exception 'Wifiwachtwoord: max. 63 tekens' using errcode = '22023'; end if;
    v_new := v_new || jsonb_build_object('wifi_password', v_val);
  end if;

  -- Knoppen: alle vijf precies één keer, in de gekozen volgorde
  for v_button in select value from jsonb_array_elements(p_page -> 'buttons') loop
    v_key := v_button ->> 'key';
    if v_key is null or not v_key = any (v_keys) or v_key = any (v_seen) then
      raise exception 'Onbekende of dubbele knop' using errcode = '22023';
    end if;
    v_seen := v_seen || v_key;
    v_val := nullif(trim(v_button ->> 'label'), '');
    if char_length(v_val) > 30 then raise exception 'Tekst op een knop: max. 30 tekens' using errcode = '22023'; end if;
    v_buttons := v_buttons || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'key', v_key,
      -- Sparen staat altijd aan: anders geraakt niemand nog bij zijn kaart
      'on', v_key = 'sparen' or coalesce(v_button -> 'on' = 'true'::jsonb, false),
      'label', v_val)));
  end loop;
  if cardinality(v_seen) <> cardinality(v_keys) then
    raise exception 'Er ontbreekt een knop' using errcode = '22023';
  end if;
  v_new := v_new || jsonb_build_object('buttons', v_buttons);

  update public.merchants set customer_page = v_new where id = p_merchant_id;

  -- Logo, slogan en reviewlink: zelfde controles als in het Huisstijl-scherm
  perform public.admin_set_branding(p_merchant_id,
    (v_branding - 'logo_url' - 'tagline' - 'review_url') || jsonb_strip_nulls(jsonb_build_object(
      'logo_url', p_shared -> 'logo_url', 'tagline', p_shared -> 'tagline', 'review_url', p_shared -> 'review_url')));

  return v_new;
end;
$$;
revoke all on function public.admin_set_customer_page(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.admin_set_customer_page(uuid, jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Anonieme feedback
-- ---------------------------------------------------------------------
create table public.feedback (
  id          uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  message     text not null check (char_length(message) between 3 and 1000),
  created_on  date not null default (now() at time zone 'Europe/Brussels')::date
);
create index feedback_merchant_idx on public.feedback (merchant_id, created_on desc);
comment on table public.feedback is 'Anoniem: bewust geen klant, login of uur bewaren.';

revoke all on public.feedback from anon, authenticated;
grant all on public.feedback to service_role;
grant select, delete on public.feedback to authenticated;
alter table public.feedback enable row level security;
create policy "feedback van eigen zaak lezen" on public.feedback
  for select to authenticated using ((select private.can_access_merchant(merchant_id)));
create policy "feedback van eigen zaak verwijderen" on public.feedback
  for delete to authenticated using ((select private.can_access_merchant(merchant_id)));

create or replace function public.leave_feedback(p_slug text, p_message text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_merchant public.merchants;
  v_message  text := trim(coalesce(p_message, ''));
begin
  select * into v_merchant from public.merchants where slug = lower(p_slug);
  if not found then raise exception 'Onbekende zaak' using errcode = 'P0002'; end if;
  if not private.page_button_on(v_merchant.customer_page, 'feedback') then
    raise exception 'Deze zaak ontvangt hier geen feedback' using errcode = '22023';
  end if;
  if char_length(v_message) not between 3 and 1000 then
    raise exception 'Schrijf een bericht van 3 tot 1000 tekens' using errcode = '22023';
  end if;
  -- Rem op misbruik. Per zaak, want per persoon tellen zou niet anoniem zijn.
  if (select count(*) from public.feedback f
       where f.merchant_id = v_merchant.id
         and f.created_on = (now() at time zone 'Europe/Brussels')::date) >= 100 then
    raise exception 'Er kwam vandaag al veel feedback binnen. Probeer het morgen opnieuw.' using errcode = '22023';
  end if;
  insert into public.feedback (merchant_id, message) values (v_merchant.id, v_message);
end;
$$;
revoke all on function public.leave_feedback(text, text) from public;
grant execute on function public.leave_feedback(text, text) to anon, authenticated;
