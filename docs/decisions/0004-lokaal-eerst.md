# 0004 – Eerst lokaal bouwen

**Datum:** 20 december 2026 · **Status:** aanvaard

## Beslissing

We bouwen en testen met de lokale Supabase (`supabase start`, in Docker). Een Supabase-account en online project maken we pas aan wanneer de webapp online moet, ten laatste bij de eerste demo op een gsm (stap 2).

## Waarom

- Geen account, kosten of klantgegevens nodig om te starten.
- Alles staat als code in de repo (migraties, testdata, configuratie). Online zetten is daarna één commando: `supabase link` en `supabase db push`.
- De automatische controle op GitHub start dezelfde lokale Supabase, zodat elke wijziging getest wordt.

## Gevolg

- Lokaal worden e-mails niet verstuurd maar getoond in een testmailbox (http://127.0.0.1:54324).
- Voor de echte omgeving moeten we nog instellen: e-mail via Resend (eigen domein), de juiste website-URL voor uitnodigingslinks en de beheerderslogin.
