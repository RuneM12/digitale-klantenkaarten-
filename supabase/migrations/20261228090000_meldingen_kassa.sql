-- =====================================================================
-- Meldingen in de kassa en Wallet-stand per klant (zie 0020)
--
-- * wallet_passes.saved: staat de Google-kaart echt in Wallet? Enkel Google
--   weet dat; de serverfunctie customer-wallet bewaart hier het antwoord.
--   Leeg = nog niet nagevraagd. Voor Apple telt apple_registrations.
-- * customer_wallet_states: Wallet-stand van alle klanten van een zaak.
-- * cashier_feed: wat de kassa moet weten van de laatste 24 uur, en de
--   aanbieding die nu loopt.
-- =====================================================================

alter table public.wallet_passes add column saved boolean;
comment on column public.wallet_passes.saved is
  'Google: staat de kaart in Wallet volgens Google? Leeg = nog niet nagevraagd. Niet gebruikt voor Apple.';

-- Klant-id -> 'apple', 'google', 'both' of 'unconfirmed' (kaart aangevraagd bij Google, nog niet bevestigd).
-- Wie er niet in staat, heeft geen kaart in Wallet.
create or replace function public.customer_wallet_states(p_merchant_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.can_access_merchant(p_merchant_id) then
    raise exception 'Geen toegang' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_object_agg(s.id, case when s.apple and s.google then 'both'
                                                when s.apple then 'apple'
                                                when s.google then 'google'
                                                else 'unconfirmed' end), '{}'::jsonb)
      from (select c.id,
                   exists (select 1 from public.apple_registrations r where r.customer_id = c.id) as apple,
                   coalesce(g.saved, false) as google,
                   g.customer_id is not null and g.saved is null as unconfirmed
              from public.customers c
              left join public.wallet_passes g on g.customer_id = c.id and g.platform = 'google'
             where c.merchant_id = p_merchant_id) s
     where s.apple or s.google or s.unconfirmed);
end;
$$;
revoke all on function public.customer_wallet_states(uuid) from public, anon;
grant execute on function public.customer_wallet_states(uuid) to authenticated;

-- events, nieuwste eerst:
--   signup: een klant meldde zich zelf aan
--   reward: een klant verdiende een beloning (bv. korting) die nog openstaat
--   gift:   een klant heeft een welkomstcadeau tegoed (sinds zijn eerste Wallet-kaart)
-- offer: het lopende bericht, zoals de klant het ziet (zie customer_offer)
create or replace function public.cashier_feed(p_merchant_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_since timestamptz := now() - interval '24 hours';
begin
  if not private.can_access_merchant(p_merchant_id) then
    raise exception 'Geen toegang' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'events', (
      select coalesce(jsonb_agg(to_jsonb(e) order by e.at desc), '[]'::jsonb)
        from (
          select * from (
            select 'signup-' || c.id as id, 'signup' as kind, c.created_at as at, c.first_name, c.last_name, null::text as title
              from public.customers c
             where c.merchant_id = p_merchant_id and c.auth_user_id is not null and c.created_at > v_since
            union all
            select 'reward-' || r.id, 'reward', r.earned_at, c.first_name, c.last_name, r.title
              from public.customer_rewards r
              join public.customers c on c.id = r.customer_id
             where r.merchant_id = p_merchant_id and r.redeemed_at is null and r.earned_at > v_since
            union all
            select 'gift-' || c.id, 'gift', w.at, c.first_name, c.last_name, c.welcome_gift
              from public.customers c
              join lateral (select min(p.created_at) as at from public.wallet_passes p where p.customer_id = c.id) w on true
             where c.merchant_id = p_merchant_id and c.welcome_gift is not null and w.at > v_since
          ) x
          order by x.at desc
          limit 50
        ) e),
    'offer', (
      select jsonb_build_object('id', b.id, 'title', b.title, 'body', b.body, 'show_until', b.show_until)
        from public.merchant_messages b
       where b.merchant_id = p_merchant_id
         and b.show_until >= (now() at time zone 'Europe/Brussels')::date
       order by b.created_at desc
       limit 1));
end;
$$;
revoke all on function public.cashier_feed(uuid) from public, anon;
grant execute on function public.cashier_feed(uuid) to authenticated;
