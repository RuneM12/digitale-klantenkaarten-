# 0006 – Klant zonder app of wachtwoord (anonieme sessie)

**Datum:** 20 december 2026 · **Status:** aanvaard

## Beslissing

Wanneer een klant het QR-bordje scant, krijgt zijn gsm een **anonieme login** van Supabase. Die wordt in de browser onthouden. Bij registratie koppelen we die login aan een klantfiche (`customers.auth_user_id`). Een volgende scan herkent de gsm meteen.

De klant leest nooit rechtstreeks tabellen. Hij werkt enkel via vaste functies: `public_merchant`, `customer_register`, `customer_card` en `request_stamp`. Die geven alleen terug wat hij mag zien (voornaam, stempels, tegoed, laatste bezoeken), dus geen notities of labels van de handelaar.

## Waarom

- Geen app en geen wachtwoord: de drempel blijft zo laag mogelijk.
- Een anonieme login is wel een echte login. Daardoor werken de beveiligingsregels en de live updates (de klant ziet zijn goedkeuring meteen) gewoon.
- Supabase beperkt het aantal anonieme logins per IP-adres (lokaal 30 per uur).

## Gevolgen en vervolg

- Safari op iPhone kan de sessie na 7 dagen zelf wissen. Een toestelcookie vangt dat op, zie [0014](0014-toestel-onthouden.md).
- Wist de klant zijn browsergegevens of koopt hij een nieuwe gsm, dan is de koppeling weg. Herstel via een e-mailcode volgt in stap 5. Daarom vragen we het e-mailadres aan (optioneel, maar aanbevolen).
- Hetzelfde e-mailadres kan geen tweede kaart maken bij dezelfde zaak.
- Online: zet in Supabase **Authentication → Sign In / Providers → Allow anonymous sign-ins** aan. Later kan er een CAPTCHA bij als er misbruik zou zijn.

## Spelregels die de database afdwingt

- Een aanvraag vervalt na 10 minuten. Een klant heeft hoogstens één open aanvraag.
- Maximaal één goedgekeurde aankoop per klant per dag (Belgische tijd). Instelbaar per zaak (`max_visits_per_day`). Die ene aankoop kan meerdere broden tellen (1 tot 20).
- Een volle kaart wordt een **tegoed** (`reward_credits`). De kaart springt terug, het overschot loopt door. Voorbeeld: 8 + 4 = 1 tegoed en 2 stempels.
- Een tegoed inwisselen wordt gelogd in `redemptions`.
