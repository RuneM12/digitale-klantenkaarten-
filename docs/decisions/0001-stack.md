# 0001 – Stack

**Datum:** 20 december 2026 · **Status:** aanvaard

## Beslissing

- **Webapp:** React + Vite + TypeScript, één app voor klantenpagina, handelaarsapp en beheer. Later als installeerbare webapp (PWA).
- **Database, logins, live updates, serverfuncties:** Supabase, regio Frankfurt (EU).
- **Hosting webapp:** Cloudflare Pages.

## Waarom

- Alles past in de gratis lagen tijdens de pilot.
- Supabase combineert database, logins, realtime en serverfuncties: minder losse diensten om te beheren.
- Gegevens blijven in de EU (GDPR).
- Geen app in de App Store nodig: klanten gebruiken een webpagina en hun Wallet-kaart.

## Alternatieven

- Firebase: minder geschikt voor gestructureerde klantgegevens en rapportering, en sterker gebonden aan Google.
- Eigen server: meer onderhoud en beveiligingswerk voor een klein team.
