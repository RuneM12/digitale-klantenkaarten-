-- =====================================================================
-- De aanbieding zelf zichtbaar na een tik op de melding
--
-- * merchant_messages.show_until: laatste dag waarop een bericht getoond wordt
--   (gekozen bij het versturen). Berichten van vroeger: enkel de dag zelf.
-- * wallet_passes.offer_*: welk bericht nu op de voorkant van de Apple-kaart
--   staat. Bij Google verloopt een bericht vanzelf (displayInterval).
-- * customer_offer: het lopende bericht, voor de klantenpagina.
-- * De ochtendtaak haalt verlopen berichten van de Apple-kaarten.
-- =====================================================================

alter table public.merchant_messages add column show_until date;
update public.merchant_messages set show_until = (created_at at time zone 'Europe/Brussels')::date;
alter table public.merchant_messages
  alter column show_until set default (now() at time zone 'Europe/Brussels')::date,
  alter column show_until set not null;

alter table public.wallet_passes
  add column offer_title text,
  add column offer_text  text,
  add column offer_until date;

-- Enkel voor klanten van de zaak: wie niet geregistreerd is, krijgt niets terug.
create or replace function public.customer_offer(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('title', b.title, 'body', b.body, 'show_until', b.show_until)
    from public.merchants m
    join public.merchant_messages b on b.merchant_id = m.id
   where m.slug = lower(p_slug)
     and private.my_customer(m.id) is not null
     and b.show_until >= (now() at time zone 'Europe/Brussels')::date
   order by b.created_at desc
   limit 1;
$$;
revoke all on function public.customer_offer(text) from public, anon;
grant execute on function public.customer_offer(text) to authenticated;

-- Zelfde ochtendtaak als voor de quote, nu ook voor zaken met een verlopen bericht op een kaart.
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
  -- Zaken met de quote aan, zaken die ze uitzetten maar waar nog een quote op een kaart staat,
  -- en zaken met een verlopen bericht op een kaart
  for v_id in
    select m.id from public.merchants m
     where exists (
       select 1 from public.wallet_passes p
        where p.merchant_id = m.id
          and (m.branding -> 'daily_quote' = 'true'::jsonb
               or p.quote_date is not null
               or p.offer_until < (now() at time zone 'Europe/Brussels')::date))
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
