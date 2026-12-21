-- Beheeroverzicht: gebruik per handelaar, enkel voor de platformbeheerder
-- met tweestapsverificatie (aal2). Geeft geen klantgegevens terug, enkel
-- tellingen, plus naam en loginstatus van de eigenaars.

create or replace function public.admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_since timestamptz := now() - interval '30 days';
  v_rows  jsonb;
begin
  if not private.is_platform_admin() then
    raise exception 'Enkel voor de beheerder met tweestapsverificatie' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(r order by r.is_demo, r.name), '[]'::jsonb) into v_rows
  from (
    select
      m.id, m.slug, m.name, m.is_demo, m.loyalty_mode, m.created_at,
      (select count(*) from public.customers c where c.merchant_id = m.id)                                   as customers,
      (select count(*) from public.customers c where c.merchant_id = m.id and c.created_at >= v_since)      as new_customers_30d,
      (select count(*) from public.customers c where c.merchant_id = m.id and c.last_visit_at >= v_since)   as active_customers_30d,
      (select count(*) from public.visits v where v.merchant_id = m.id and v.created_at >= v_since)         as visits_30d,
      (select coalesce(sum(v.stamps), 0) from public.visits v where v.merchant_id = m.id and v.created_at >= v_since) as stamps_30d,
      (select count(*) from public.redemptions x where x.merchant_id = m.id and x.created_at >= v_since)    as redemptions_30d,
      (select count(*) from public.wallet_passes w where w.merchant_id = m.id)                              as wallet_cards,
      (select count(*) from public.push_subscriptions p where p.merchant_id = m.id)                         as push_subscribers,
      (select count(*) from public.merchant_messages mm where mm.merchant_id = m.id and mm.created_at >= v_since) as messages_30d,
      (select count(*) from public.scan_requests s where s.merchant_id = m.id and s.status = 'pending')    as pending_requests,
      greatest(
        (select max(v.created_at) from public.visits v where v.merchant_id = m.id),
        (select max(s.created_at) from public.scan_requests s where s.merchant_id = m.id),
        (select max(c.created_at) from public.customers c where c.merchant_id = m.id)
      ) as last_activity,
      (select coalesce(jsonb_agg(jsonb_build_object(
                'email', u.email,
                'role', mb.role,
                'invited_at', u.invited_at,
                'confirmed', u.email_confirmed_at is not null,
                'last_sign_in_at', u.last_sign_in_at
              ) order by mb.created_at), '[]'::jsonb)
         from public.merchant_members mb
         join auth.users u on u.id = mb.user_id
        where mb.merchant_id = m.id) as members
    from public.merchants m
  ) r;

  return v_rows;
end;
$$;
revoke all on function public.admin_overview() from public, anon;
grant execute on function public.admin_overview() to authenticated;
