# Digitale klantenkaarten – loyaliteitsplatform

Eén platform waarop lokale handelaars hun klantenkaart (stempels of punten), klantenbestand en berichten beheren. Gebouwd door Home by Five.

De eerste zaak op het platform is de fictieve demozaak **Rune The Baker**, om aan ondernemers te tonen. Echte handelaars volgen daarna.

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

**Stap 2 (scannen en goedkeuren)** is klaar:

- Klantenpagina `/s/<zaak>`: de klant scant het QR-bordje, maakt zonder app of wachtwoord een kaart aan en krijgt de welkomststempel.
- "Stempel aanvragen" verschijnt live op de kassa, met een geluidje. De kassa kiest het aantal broden (+1, +2, +3 of een ander getal) en keurt goed of weigert. De gsm van de klant toont het resultaat meteen.
- Volle kaart = beloning als tegoed; het overschot loopt door. Inwisselen aan de kassa.
- Klant zonder gsm? Opzoeken op naam of e-mail en manueel stempels geven.
- Tabblad QR-bordje: afdrukken of als afbeelding downloaden.

**Stap 3 (klantfiche, correcties en medewerkers)** is klaar:

- Klantenlijst met zoeken en sorteren (ook op eerstvolgende verjaardag). Tik op een klant voor de fiche: gegevens, verjaardag, stempelkaart, tegoed en geschiedenis.
- Gegevens aanpassen, en een klant verwijderen op zijn vraag (privacy).
- Stempels corrigeren met een verplichte reden. Elke correctie komt in het logboek.
- Logboek: elke stempel, correctie, inwisseling en weigering, met wie het deed.
- Medewerkers met pincode (optie, standaard uit): kassier of beheerder. Zie [0007](docs/decisions/0007-medewerkers-met-pincode.md).
- Werkt op gsm, tablet en computer.

**Overzicht voor de zaakvoerder**: tabblad Overzicht met bezoeken vandaag en deze week, aantal klanten, nieuwe klanten, beloningen, een grafiek van de bezoeken per week, en lijstjes met wie binnenkort jarig is, wie bijna een beloning heeft en wie al een maand niet meer kwam. Een melding toont wanneer er klanten aan de kassa wachten. Enkel voor de eigenaar of een beheerder.

**Stap 4 (Wallet-kaart en meldingen)**, deel 1 is klaar:

- Google Wallet: de klant tikt op "Toevoegen aan Google Wallet" en krijgt de stempelkaart van de zaak in zijn Wallet. Na elke stempel past de kaart zich vanzelf aan (database-trigger `customers_wallet_sync` → serverfunctie `wallet-sync`).
- Webmeldingen: "Meldingen aanzetten" op de klantenpagina. Op een iPhone eerst "Zet op beginscherm" (iOS 16.4 of nieuwer). Het sleutelpaar maakt de serverfunctie zelf aan; het staat in de tabel `push_vapid` en komt nooit in de code.
- Automatische meldingen: "bijna aan uw beloning" (zodra de klant de drempel haalt) en "gefeliciteerd" (bij een volle kaart). Elke melding vertrekt maar één keer.
- Bericht naar alle klanten vanuit het Overzicht (eigenaar of beheerder), max. 1 per dag. Gaat via de Wallet-kaart en via webmeldingen. De tekst staat in de melding zelf, en daarna op de kaart en bovenaan de klantenpagina zolang de zaak kiest. Zie [0009](docs/decisions/0009-aanbieding-zichtbaar.md).
- Nodig in Supabase: edge secret `GOOGLE_WALLET_SA_JSON` (sleutel van het Google-serviceaccount) en de rijen `functions_url` en `anon_key` in `private.app_config`.
- De Google-kaart staat in testmodus tot de publicatierechten aangevraagd zijn in de Pay & Wallet-console.

**Melding bij een nieuwe aanvraag** (optie per zaak, standaard uit): vink ze aan in /admin → Uw zaken. In de kassa zet de zaakvoerder per toestel de meldingen aan. Daarna komt er een melding met het volgnummer en de voornaam, ook als de pagina dicht is (database-trigger `scan_requests_push` → serverfunctie `request-push`). Op een iPhone eerst "Zet op beginscherm". Afmelden zet de meldingen op dat toestel uit. Zie [0010](docs/decisions/0010-melding-nieuwe-aanvraag.md).

**Welkomstmail** (optie per zaak, standaard uit): zodra een nieuwe klant op "Toevoegen aan Wallet" tikt, krijgt hij één mail in de huisstijl van de zaak (database-trigger `wallet_passes_welcome_mail` → serverfunctie `welcome-mail` → Resend). De tekst staat in `merchant_welcome_mail`. Nodig in Supabase: de secrets `RESEND_API_KEY` en `MAIL_FROM`. Zie [0012](docs/decisions/0012-welkomstmail.md).

**Welkomstmelding via Wallet** (optie per zaak, standaard uit): zodra een nieuwe klant de kaart bewaarde, krijgt hij één melding op zijn gsm. Apple: de iPhone registreert zich bij `apple-wallet`. Google: de callback op de kaartsoort roept `wallet-welcome` aan (online zetten zónder JWT-controle). De tekst staat in `merchant_welcome_push`. Zie [0015](docs/decisions/0015-welkomstmelding-wallet.md).

**Welkomstcadeau** (per zaak, `merchants.welcome_gift`): een nieuwe klant met een Wallet-kaart heeft één keer een cadeau tegoed. De kassa en de klantfiche tonen het tot iemand op "Meegegeven" tikt; daarna staat het in het logboek. Zie [0013](docs/decisions/0013-welkomstcadeau-kassa.md).

**Beloningen per zaak**: 1 tot 5 beloningen, elk bij een aantal stempels, en optioneel een bedrag per stempel (bv. € 25). De kassa tikt dan het aankoopbedrag in en de app rekent de stempels uit. Instellen in /admin → Huisstijl. Zie [0016](docs/decisions/0016-beloningen-per-stand.md).

**Huisstijl per zaak**: in het beheerscherm (/admin) heeft elke zaak een knop **Huisstijl**. Daar laad je het logo op (PNG/JPG/WebP, max. 2 MB, opslag `logos` in Supabase), kies je vier kleuren, een slogan, een tekstlogo (als er geen afbeelding is) en de beloningen, met een voorbeeld van de klantenpagina en de Wallet-kaart. Bewaren werkt ook meteen de Google Wallet-kaartsoort bij. Enkel voor de platformbeheerder met tweestapsverificatie.

**Klantenpagina per zaak**: in /admin heeft elke zaak een knop **Klantenpagina**. Daar stel je de omslagfoto, het logo, de slogan en de knoppen in (sparen, menu, wifi, anonieme feedback, Google-review): aan of uit, volgorde, tekst en link, met een live voorbeeld. Een knop zonder link of gegevens blijft verborgen. De zaakvoerder leest de anonieme feedback onder Overzicht. Zie [0008](docs/decisions/0008-klantenpagina-instelbaar.md).

**Links op de Wallet-kaart**: de website en de reviewlink stel je in bij Huisstijl. De website staat als tegel onder de Apple-kaart (iOS 27 en later) en als knop op de Google-kaart. Beide links staan ook op de achterkant (Apple) en bij de kaartgegevens (Google). Bewaren werkt ook de bestaande kaarten bij. Zie [0011](docs/decisions/0011-websiteknop-wallet.md).

**Quote van de dag** (optie per zaak, standaard uit): vink ze aan in het Huisstijl-scherm. Elke ochtend tussen 5 en 7 uur krijgt elke Wallet-kaart van die zaak een nieuwe zin, zonder melding voor de klant (pg_cron-taak `dagelijkse-quote` → serverfunctie `daily-quote`). Op de Google-kaart staat ze bij de kaartgegevens, op de Apple-kaart op de achterkant. De zinnen staan in `supabase/functions/_shared/quotes.ts` en zijn zelf geschreven.

**Twee ingangen**: zaakvoerders melden zich aan op `/login`, de platformbeheerder op `/beheer` (donker scherm, daarna 2FA-code en het beheer op `/admin`).

**Beheeroverzicht**: /admin heeft vier tabbladen (Recent gebruik, Uw zaken, Apple en Google Wallet, Nieuwe zaak) en toont per zaak het gebruik (klanten, nieuwe klanten, bezoeken, stempels en beloningen van de laatste 30 dagen, Wallet-kaarten, laatste activiteit) en of de eigenaar al ingelogd is. Per zaak: **Openen** (de beheerder werkt in kassa, klanten en overzicht van die zaak via `/app?zaak=<link>`), **Huisstijl**, **Inloglink** (eenmalige link, 1 uur geldig, edge function `admin-login-link`, die de beheerder zelf doorstuurt) en **Klantenlink**. Alles enkel voor de platformbeheerder met tweestapsverificatie (RPC `admin_overview`).

Volgende stap: Apple Wallet (wacht op de activatie van het Apple-ontwikkelaarsaccount).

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

De klantenpagina van de demozaak: http://localhost:5173/s/rune-the-baker. Open ze in een ander browservenster (of op je gsm zodra de app online staat) en vraag een stempel aan. Op de kassa verschijnt de aanvraag live.

Testlogins (enkel lokaal):

| Wie | E-mail | Wachtwoord |
|---|---|---|
| Platformbeheerder | `beheerder@demo.test` | `Demo-wachtwoord1` |
| Rune The Baker | `bakker@demo.test` | `Demo-wachtwoord1` |

De beheerder moet bij de eerste keer een authenticator-app koppelen (Google Authenticator, 1Password, …). E-mails (uitnodigingen, wachtwoord vergeten) worden lokaal niet echt verstuurd; je leest ze op http://127.0.0.1:54324.

Handige commando's:

```bash
supabase db reset     # database leegmaken en opnieuw vullen met de testdata
supabase test db      # beveiligingstests draaien
```

## Automatische controle

Bij elke pull request controleert GitHub automatisch dat de webapp bouwt, dat alle beveiligingstests slagen en dat de testlogins werken. Een groen vinkje bij de pull request betekent dat alles in orde is.

## Online zetten (Cloudflare Pages, gratis)

Instellingen in Cloudflare Pages (Settings → Build):

| Instelling | Waarde |
|---|---|
| Framework preset | None |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Root directory | leeg laten |

Variabelen (Settings → Variables and Secrets): `VITE_SUPABASE_URL` (projectadres) en `VITE_SUPABASE_ANON_KEY` (de *publishable* key, nooit de secret key). De Node-versie (22) staat in `.node-version`.

De `package.json` in de hoofdmap bouwt `apps/web` en kopieert het resultaat naar `./dist`.
