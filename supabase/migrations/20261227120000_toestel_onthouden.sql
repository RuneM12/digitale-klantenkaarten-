-- =====================================================================
-- Een vaste klant blijven herkennen, ook als de browser zijn sessie vergat
--
-- Safari wist de opslag van de klantenpagina na 7 dagen zonder bezoek. De gsm
-- krijgt dan een nieuwe anonieme login en de klant leek "nieuw". Een cookie met
-- een willekeurige sleutel (apps/web/functions/api/toestel.js) koppelt de kaart opnieuw.
-- Hier staat enkel een hash van die sleutel.
-- =====================================================================

create table private.customer_devices (
  token_hash   text primary key,
  auth_user_id uuid not null references auth.users (id) on delete cascade,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz not null default now()
);
create index customer_devices_user_idx on private.customer_devices (auth_user_id);
create index customer_devices_last_used_idx on private.customer_devices (last_used_at);
alter table private.customer_devices enable row level security;
revoke all on private.customer_devices from public, anon, authenticated;
comment on table private.customer_devices is
  'Toestellen van klanten (hash van de cookie). Vervalt na 400 dagen zonder bezoek. Enkel via customer_device.';

-- Onbekende sleutel: onthouden voor deze login, als die al een kaart heeft.
-- Bekende sleutel van een vorige login: de kaarten verhuizen naar de huidige login.
create or replace function public.customer_device(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  v_hash     text;
  v_old      uuid;
  v_restored integer := 0;
begin
  if v_uid is null then raise exception 'Geen sessie' using errcode = '42501'; end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'Ongeldige sleutel' using errcode = '22023';
  end if;
  v_hash := encode(sha256(convert_to(p_token, 'UTF8')), 'hex');

  delete from private.customer_devices where last_used_at < now() - interval '400 days';

  select auth_user_id into v_old from private.customer_devices where token_hash = v_hash for update;
  if not found then
    if not exists (select 1 from public.customers where auth_user_id = v_uid) then
      return jsonb_build_object('remembered', false, 'restored', 0);
    end if;
    insert into private.customer_devices (token_hash, auth_user_id) values (v_hash, v_uid)
    on conflict (token_hash) do nothing;
    return jsonb_build_object('remembered', true, 'restored', 0);
  end if;

  if v_old <> v_uid then
    -- Heeft de huidige login bij een zaak al een kaart, dan blijft die staan.
    with moved as (
      update public.customers c set auth_user_id = v_uid
       where c.auth_user_id = v_old
         and not exists (select 1 from public.customers x
                          where x.merchant_id = c.merchant_id and x.auth_user_id = v_uid)
      returning c.id
    ), requests as (
      -- Een open aanvraag blijft zo ook live te volgen
      update public.scan_requests r set requested_by = v_uid
        from moved where r.customer_id = moved.id and r.requested_by = v_old and r.status = 'pending'
    )
    select count(*)::int into v_restored from moved;
  end if;
  update private.customer_devices set auth_user_id = v_uid, last_used_at = now() where token_hash = v_hash;

  return jsonb_build_object('remembered', true, 'restored', v_restored);
end;
$$;
revoke all on function public.customer_device(text) from public, anon;
grant execute on function public.customer_device(text) to authenticated;
