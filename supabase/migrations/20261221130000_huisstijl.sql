-- =====================================================================
-- Huisstijl per zaak, in te stellen door de platformbeheerder
--
-- * Opslag "logos" (openbaar leesbaar, want het logo staat op de klantenpagina
--   en op de Wallet-kaart). Enkel de platformbeheerder mag er iets in zetten.
--   Geen SVG: daar kan code in zitten.
-- * admin_set_branding: kleuren, slogan, tekstlogo, logo-afbeelding en de naam
--   van de beloning. Enkel toegelaten velden, kleuren als #RRGGBB.
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('logos', 'logos', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
   set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "logos: beheerder leest" on storage.objects
  for select to authenticated
  using (bucket_id = 'logos' and (select private.is_platform_admin()));
create policy "logos: beheerder laadt op" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'logos' and (select private.is_platform_admin()));
create policy "logos: beheerder vervangt" on storage.objects
  for update to authenticated
  using (bucket_id = 'logos' and (select private.is_platform_admin()))
  with check (bucket_id = 'logos' and (select private.is_platform_admin()));
create policy "logos: beheerder verwijdert" on storage.objects
  for delete to authenticated
  using (bucket_id = 'logos' and (select private.is_platform_admin()));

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
  end if;

  return v_new;
end;
$$;
revoke all on function public.admin_set_branding(uuid, jsonb, text) from public, anon;
grant execute on function public.admin_set_branding(uuid, jsonb, text) to authenticated;
