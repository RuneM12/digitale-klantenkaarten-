# Digitale klantenkaarten – loyaliteitsplatform

Eén platform waarop lokale handelaars hun klantenkaart (stempels of punten), klantenbestand en berichten beheren. Gebouwd door Home by Five.

De eerste zaak op het platform is de fictieve demozaak **Bakkerij Moriau**, om aan ondernemers te tonen. Echte handelaars volgen daarna.

## Wat staat waar

| Map | Inhoud |
|---|---|
| `apps/web/` | De webapp: aanmelden, handelaarsapp en beheerscherm (React + Vite) |
| `supabase/migrations/` | Het datamodel en de beveiligingsregels van de database |
| `supabase/functions/` | Serverfuncties (bv. een nieuwe handelaar aanmaken) |
| `supabase/tests/` | Automatische tests die controleren dat handelaar A nooit gegevens van handelaar B ziet |
| `supabase/seed.sql` | Testdata voor lokaal gebruik: demozaak en twee testlogins |
| `docs/decisions/` | Elke technische beslissing, kort uitgelegd |

## Stand van zaken

**Stap 1 (basis en logins)** is klaar:

- Database met handelaars, logins, medewerkers, klanten, beloningen, bezoeken en correcties.
- Elke handelaar ziet enkel zijn eigen gegevens. Dat wordt afgedwongen in de database zelf en gecontroleerd door 28 automatische tests.
- Aanmelden met e-mail en wachtwoord, wachtwoord vergeten, uitnodiging per e-mail.
- Beheerscherm voor de platformbeheerder, met tweestapsverificatie. Daar maak je een nieuwe handelaar aan; de eigenaar krijgt een e-mail om zijn wachtwoord te kiezen.
- Startscherm voor de handelaar met zijn klantenlijst.

Volgende stap: klantenpagina en kassatabblad (stempels en punten toekennen, live updates).

## Lokaal uitproberen

Nodig: [Docker Desktop](https://www.docker.com/products/docker-desktop/), [Node.js 22](https://nodejs.org) en de [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started). Je hebt hiervoor **geen** Supabase-account nodig.

```bash
# 1. Database en logins lokaal starten (eerste keer duurt enkele minuten)
supabase start

# 2. Webapp instellen en starten
cd apps/web
cp .env.example .env.local     # vul de "Publishable" of "anon" key in die stap 1 toont
npm install
npm run dev                    # open http://localhost:5173
```

Testlogins (enkel lokaal):

| Wie | E-mail | Wachtwoord |
|---|---|---|
| Platformbeheerder | `beheerder@demo.test` | `Demo-wachtwoord1` |
| Bakkerij Moriau | `bakkerij@demo.test` | `Demo-wachtwoord1` |

De beheerder moet bij de eerste keer een authenticator-app koppelen (Google Authenticator, 1Password, …). E-mails (uitnodigingen, wachtwoord vergeten) worden lokaal niet echt verstuurd; je leest ze op http://127.0.0.1:54324.

Handige commando's:

```bash
supabase db reset     # database leegmaken en opnieuw vullen met de testdata
supabase test db      # beveiligingstests draaien
```

## Automatische controle

Bij elke pull request controleert GitHub automatisch dat de webapp bouwt, dat alle beveiligingstests slagen en dat de testlogins werken. Een groen vinkje bij de pull request betekent dat alles in orde is.
