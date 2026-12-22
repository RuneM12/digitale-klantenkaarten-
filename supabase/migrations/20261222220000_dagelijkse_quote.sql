-- =====================================================================
-- Quote van de dag op de Wallet-kaart (optie per zaak, standaard uit)
--
-- * merchants.branding.daily_quote: aan of uit, via het Huisstijl-scherm.
-- * wallet_passes.quote_date: van welke dag de quote op de kaart is (leeg =
--   geen quote). Zo wordt elke kaart maar één keer per dag bijgewerkt.
-- * Elke ochtend vraagt de database per zaak de serverfunctie daily-quote om
--   de kaarten bij te werken. De quotes zelf staan in _shared/quotes.ts.
-- =====================================================================

alter table public.wallet_passes add column quote_date date;

create or replace function private.queue_daily_quotes()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url   text;
  v_key   text;
  v_id    uuid;
  v_count integer := 0;
begin
  select value into v_url from private.app_config where key = 'functions_url';
  select value into v_key from private.app_config where key = 'anon_key';
  if v_url is null or v_key is null or to_regproc('net.http_post') is null then
    return 0;
  end if;
  -- Zaken met de optie aan, en zaken die ze uitzetten maar waar nog een quote op een kaart staat
  for v_id in
    select m.id from public.merchants m
     where exists (
       select 1 from public.wallet_passes p
        where p.merchant_id = m.id
          and (m.branding -> 'daily_quote' = 'true'::jsonb or p.quote_date is not null))
  loop
    execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 120000)'
      using v_url || '/daily-quote',
            jsonb_build_object('merchant_id', v_id),
            jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key, 'apikey', v_key);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function private.queue_daily_quotes() from public, anon, authenticated;

-- 04:00 en 05:00 UTC: tussen 5 en 7 uur 's ochtends in België, zomer en winter. De tweede
-- ronde neemt enkel de kaarten mee die de eerste keer niet lukten.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('dagelijkse-quote', '0 4,5 * * *', 'select private.queue_daily_quotes()');
exception when others then
  raise notice 'pg_cron niet beschikbaar (lokaal): de dagelijkse quote wordt niet ingepland';
end;
$$;

-- admin_set_branding aanvaardt nu ook daily_quote (true of false).
create or replace function public.admin_set_branding(
  p_merchant_id uuid,
  p_branding jsonb,
  p_reward_title text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old   jsonb;
  v_new   jsonb := '{}'::jsonb;
  v_key   text;
  v_val   text;
  v_logo  jsonb;
begin
  if not private.is_platform_admin() then
    raise exception 'Enkel voor de platformbeheerder' using errcode = '42501';
  end if;
  if coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'Bevestig eerst met uw tweestapsverificatie' using errcode = '42501';
  end if;
  select branding into v_old from public.merchants where id = p_merchant_id for update;
  if not found then raise exception 'Zaak niet gevonden' using errcode = 'P0002'; end if;
  if jsonb_typeof(coalesce(p_branding, '{}'::jsonb)) <> 'object' then
    raise exception 'Ongeldige huisstijl' using errcode = '22023';
  end if;

  -- Kleuren
  foreach v_key in array array['primary_color', 'background_color', 'accent_color', 'highlight_color'] loop
    v_val := nullif(trim(p_branding ->> v_key), '');
    if v_val is not null then
      if v_val !~ '^#[0-9a-fA-F]{6}$' then
        raise exception 'Kleur % moet de vorm #RRGGBB hebben', v_key using errcode = '22023';
      end if;
      v_new := v_new || jsonb_build_object(v_key, lower(v_val));
    end if;
  end loop;

  -- Slogan
  v_val := nullif(trim(p_branding ->> 'tagline'), '');
  if v_val is not null then
    if char_length(v_val) > 60 then raise exception 'Slogan: max. 60 tekens' using errcode = '22023'; end if;
    v_new := v_new || jsonb_build_object('tagline', v_val);
  end if;

  -- Links op de Wallet-kaart: website en reviews (enkel https)
  foreach v_key in array array['website_url', 'review_url'] loop
    v_val := nullif(trim(p_branding ->> v_key), '');
    if v_val is not null then
      if v_val !~ '^https://[^[:space:]<>"]{3,}$' or char_length(v_val) > 300 then
        raise exception 'De link moet beginnen met https:// (max. 300 tekens)' using errcode = '22023';
      end if;
      v_new := v_new || jsonb_build_object(v_key, v_val);
    end if;
  end loop;

  -- Quote van de dag op de Wallet-kaart: enkel bewaren als ze aan staat
  if p_branding -> 'daily_quote' = 'true'::jsonb then
    v_new := v_new || jsonb_build_object('daily_quote', true);
  end if;

  -- Logo-afbeelding: enkel uit onze eigen opslag "logos"
  v_val := nullif(trim(p_branding ->> 'logo_url'), '');
  if v_val is not null then
    if v_val !~ '^https://[a-z0-9.-]+/storage/v1/object/public/logos/[A-Za-z0-9._/-]+$'
       and v_val !~ '^http://(127\.0\.0\.1|localhost)(:[0-9]+)?/storage/v1/object/public/logos/[A-Za-z0-9._/-]+$' then
      raise exception 'Het logo moet via het Huisstijl-scherm opgeladen worden' using errcode = '22023';
    end if;
    v_new := v_new || jsonb_build_object('logo_url', v_val);
  end if;

  -- Tekstlogo (titel + regel eronder); de broodtekening blijft enkel voor de demozaak
  v_logo := p_branding -> 'logo_text';
  if v_logo is not null and jsonb_typeof(v_logo) = 'object' and nullif(trim(v_logo ->> 'title'), '') is not null then
    if char_length(trim(v_logo ->> 'title')) > 40 or char_length(coalesce(trim(v_logo ->> 'subtitle'), '')) > 40 then
      raise exception 'Tekstlogo: max. 40 tekens per regel' using errcode = '22023';
    end if;
    v_new := v_new || jsonb_build_object('logo_text', jsonb_strip_nulls(jsonb_build_object(
      'title', trim(v_logo ->> 'title'),
      'subtitle', nullif(trim(v_logo ->> 'subtitle'), ''),
      'illustration', case when v_logo ->> 'illustration' = 'sourdough' then 'sourdough' end
    )));
  end if;

  -- Velden die dit scherm niet beheert (bv. een apart Wallet-logo) blijven staan
  if v_old ? 'wallet_logo_url' then
    v_new := v_new || jsonb_build_object('wallet_logo_url', v_old -> 'wallet_logo_url');
  end if;

  update public.merchants set branding = v_new where id = p_merchant_id;

  -- Naam van de beloning (eerste actieve stempelbeloning)
  if nullif(trim(p_reward_title), '') is not null then
    if char_length(trim(p_reward_title)) > 80 then
      raise exception 'Beloning: max. 80 tekens' using errcode = '22023';
    end if;
    update public.rewards set title = trim(p_reward_title)
     where id = (select id from public.rewards
                  where merchant_id = p_merchant_id and kind = 'stamps' and active
                  order by threshold limit 1);
    if not found then
      -- Nieuwe zaak zonder beloning: aanmaken bij een volle kaart
      insert into public.rewards (merchant_id, kind, threshold, title)
      select p_merchant_id, 'stamps', m.stamp_goal, trim(p_reward_title)
        from public.merchants m where m.id = p_merchant_id;
    end if;
  end if;

  return v_new;
end;
$$;
