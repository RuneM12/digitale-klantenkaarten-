-- =====================================================================
-- Staat de kaart van deze klant al in Wallet?
--
-- De klantenpagina verbergt daarmee "Toevoegen aan Wallet".
-- * apple:  een iPhone registreerde de kaart. Verwijdert de klant ze uit
--           Wallet, dan wist Apple die registratie en komt de knop terug.
-- * google: de klant vroeg ooit een kaart aan. Of ze ook bewaard is, weet
--           enkel Google: de serverfunctie customer-wallet vraagt dat na.
-- =====================================================================

create or replace function public.customer_wallet_status(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'apple', exists (select 1 from public.apple_registrations r where r.customer_id = c.id),
    'google', exists (select 1 from public.wallet_passes w where w.customer_id = c.id and w.platform = 'google')
  )
    from public.merchants m
    join public.customers c on c.id = private.my_customer(m.id)
   where m.slug = lower(p_slug);
$$;
revoke all on function public.customer_wallet_status(text) from public, anon;
grant execute on function public.customer_wallet_status(text) to authenticated;
