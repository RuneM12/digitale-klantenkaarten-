-- =====================================================================
-- Hoe krijgt een klant zijn stempels? Per zaak te kiezen (zie 0030)
--
--   request  de klant vraagt zelf een stempel aan, de zaak keurt goed
--   scan     de zaak scant de QR-code op de kaart van de klant
--   both     allebei (standaard, zoals het voordien was)
--
-- Enkel de platformbeheerder wijzigt dit (admin_set_stamp_method).
-- =====================================================================

-- De browser krijgt geen update-recht op deze kolom: wijzigen kan enkel via de functie hieronder.
alter table public.merchants add column stamp_method text not null default 'both'
  check (stamp_method in ('request', 'scan', 'both'));
comment on column public.merchants.stamp_method is
  'request = klant vraagt aan en zaak keurt goed, scan = zaak scant de QR-code op de kaart, both = allebei. Enkel de platformbeheerder wijzigt dit.';

create or replace function public.admin_set_stamp_method(p_merchant_id uuid, p_method text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_platform_admin() then
    raise exception 'Enkel voor de beheerder met tweestapsverificatie' using errcode = '42501';
  end if;
  if coalesce(p_method, '') not in ('request', 'scan', 'both') then
    raise exception 'Kies hoe de klant zijn stempels krijgt' using errcode = '22023';
  end if;
  update public.merchants set stamp_method = p_method where id = p_merchant_id;
  if not found then raise exception 'Onbekende zaak' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.admin_set_stamp_method(uuid, text) from public, anon;
grant execute on function public.admin_set_stamp_method(uuid, text) to authenticated;

-- Gelijk aan de versie van 20261227160000, met stamp_method erbij.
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
    -- beloning bij de volle kaart
    'reward_title', (select t.title from public.reward_tiers(m.id) t order by t.threshold desc limit 1),
    'rewards', coalesce((select jsonb_agg(jsonb_build_object('threshold', t.threshold, 'title', t.title) order by t.threshold)
                           from public.reward_tiers(m.id) t), '[]'::jsonb),
    'welcome_gift', m.welcome_gift, 'euro_per_stamp', m.euro_per_stamp, 'stamp_method', m.stamp_method
  )
  from public.merchants m where m.slug = lower(p_slug);
$$;

-- Gelijk aan de versie van 20261220160000, met de controle op stamp_method erbij.
create or replace function public.request_stamp(p_slug text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_merchant_id uuid;
  v_method text;
  v_customer_id uuid;
  v_request_id uuid;
begin
  select id, stamp_method into v_merchant_id, v_method from public.merchants where slug = lower(p_slug);
  if not found then raise exception 'Onbekende zaak' using errcode = 'P0002'; end if;

  v_customer_id := private.my_customer(v_merchant_id);
  if v_customer_id is null then raise exception 'Nog niet geregistreerd' using errcode = '42501'; end if;

  if v_method = 'scan' then
    raise exception 'Toon de QR-code op uw kaart aan de kassa' using errcode = '22023';
  end if;

  -- Er staat al een aanvraag open: die gebruiken we opnieuw (geen dubbele meldingen).
  select id into v_request_id from public.scan_requests
   where customer_id = v_customer_id and status = 'pending'
     and created_at > now() - interval '10 minutes'
   order by created_at desc limit 1;
  if v_request_id is not null then return v_request_id; end if;

  insert into public.scan_requests (merchant_id, customer_id, requested_by)
  values (v_merchant_id, v_customer_id, auth.uid())
  returning id into v_request_id;
  return v_request_id;
end;
$$;
