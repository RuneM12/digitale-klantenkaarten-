-- Zaakvoerders zien het woord "beheer" niet meer: dat is enkel voor het platformbeheer.
-- Medewerkers met extra rechten heten nu "verantwoordelijke".
create or replace function private.acting_staff(p_merchant_id uuid, p_token text, p_manager_only boolean default false)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_mode  boolean;
  v_staff public.staff;
begin
  if not private.can_access_merchant(p_merchant_id) then
    raise exception 'Geen toegang' using errcode = '42501';
  end if;
  select staff_mode into v_mode from public.merchants where id = p_merchant_id;
  if not coalesce(v_mode, false) then
    return null;
  end if;
  v_staff := private.session_staff(p_merchant_id, p_token);
  if v_staff.id is null then
    raise exception 'Meld u eerst aan met uw naam en pincode' using errcode = '42501', hint = 'staff_required';
  end if;
  if p_manager_only and not v_staff.is_manager then
    raise exception 'Enkel een verantwoordelijke mag dit' using errcode = '42501', hint = 'manager_required';
  end if;
  return v_staff.id;
end;
$$;
revoke all on function private.acting_staff(uuid, text, boolean) from public, authenticated;
create or replace function public.save_staff(
  p_merchant_id uuid,
  p_staff_id uuid,
  p_display_name text,
  p_pin text default null,
  p_is_manager boolean default false,
  p_active boolean default true,
  p_staff_token text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id   uuid := p_staff_id;
  v_name text := trim(coalesce(p_display_name, ''));
  v_mode boolean;
begin
  perform private.acting_staff(p_merchant_id, p_staff_token, true);
  if char_length(v_name) < 1 or char_length(v_name) > 40 then
    raise exception 'Geef een naam op (max. 40 tekens)' using errcode = '22023';
  end if;
  if p_pin is not null and p_pin !~ '^[0-9]{4,6}$' then
    raise exception 'De pincode bestaat uit 4 tot 6 cijfers' using errcode = '22023';
  end if;

  if v_id is null then
    if p_pin is null then
      raise exception 'Kies een pincode voor de nieuwe medewerker' using errcode = '22023';
    end if;
    insert into public.staff (merchant_id, display_name, pin_hash, is_manager, active)
    values (p_merchant_id, v_name, extensions.crypt(p_pin, extensions.gen_salt('bf')), coalesce(p_is_manager, false),
            coalesce(p_active, true))
    returning id into v_id;
  else
    update public.staff
       set display_name = v_name,
           pin_hash = case when p_pin is null then pin_hash else extensions.crypt(p_pin, extensions.gen_salt('bf')) end,
           failed_attempts = case when p_pin is null then failed_attempts else 0 end,
           locked_until = case when p_pin is null then locked_until end,
           is_manager = coalesce(p_is_manager, false),
           active = coalesce(p_active, true)
     where id = v_id and merchant_id = p_merchant_id;
    if not found then raise exception 'Onbekende medewerker' using errcode = 'P0002'; end if;
    if not coalesce(p_active, true) then
      delete from public.staff_sessions where staff_id = v_id;
    end if;
  end if;

  -- Met de optie aan moet er altijd een actieve beheerder overblijven
  select staff_mode into v_mode from public.merchants where id = p_merchant_id;
  if v_mode and not exists (select 1 from public.staff
                             where merchant_id = p_merchant_id and active and is_manager and pin_hash is not null) then
    raise exception 'Er moet minstens één actieve verantwoordelijke blijven' using errcode = '22023';
  end if;
  return v_id;
exception
  when unique_violation then
    raise exception 'Er is al een medewerker met die naam' using errcode = '23505';
end;
$$;
create or replace function public.set_staff_mode(p_merchant_id uuid, p_on boolean, p_staff_token text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.acting_staff(p_merchant_id, p_staff_token, true);
  if p_on and not exists (select 1 from public.staff
                           where merchant_id = p_merchant_id and active and is_manager and pin_hash is not null) then
    raise exception 'Maak eerst een verantwoordelijke met pincode aan' using errcode = '22023';
  end if;
  update public.merchants set staff_mode = coalesce(p_on, false) where id = p_merchant_id;
  if not coalesce(p_on, false) then
    delete from public.staff_sessions where merchant_id = p_merchant_id;
  end if;
end;
$$;
