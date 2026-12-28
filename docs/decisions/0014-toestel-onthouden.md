# 0014 – Vaste klant blijven herkennen met een toestelcookie

**Datum:** 27 december 2026 · **Status:** voorgesteld

## Probleem

De klant logt niet in: zijn gsm onthoudt een anonieme sessie in de browseropslag ([0006](0006-klant-zonder-wachtwoord.md)). Safari wist opslag die JavaScript zette na 7 dagen Safari-gebruik zonder tik op de site ([WebKit](https://webkit.org/tracking-prevention/)). Een klant die om de paar weken komt, leek dan nieuw en zijn e-mailadres gaf de fout "heeft al een kaart".

## Beslissing

- Een kleine serverfunctie op hetzelfde adres (`apps/web/functions/api/toestel.js`, Cloudflare Pages Functions) zet een cookie met een willekeurige sleutel. De limiet van 7 dagen geldt niet voor zulke servercookies. Ze blijft 400 dagen geldig en verlengt bij elk bezoek.
- Vergat de browser de sessie, dan koppelt de databasefunctie `customer_device` de kaart aan de nieuwe sessie.
- De cookie is `HttpOnly`: scripts op de pagina kunnen ze niet lezen. De database bewaart enkel een hash.
- Enkel wie een kaart heeft, krijgt de cookie. Ze dient alleen om de eigen kaart te tonen, niet om mensen te volgen. Vermeld ze wel in de privacyverklaring.

## Alternatieven

- **Code per e-mail:** werkt ook op een nieuwe gsm, maar kost de klant bij elke keer moeite en vraagt een e-mailadres. Blijft gepland als aanvulling.
- **De Supabase-sessie zelf in een cookie:** die sleutel wisselt voortdurend, waardoor een oude cookie de sessie kan blokkeren.

## Gevolgen

- Werkt de functie niet, dan gedraagt de pagina zich zoals voorheen.
- Wist de klant zelf zijn websitegegevens of gebruikt hij een andere gsm of browser, dan is de kaart nog altijd weg.
- Cookies horen bij één webadres. Bij een eigen domeinnaam moeten bestaande klanten opnieuw herkend worden: verhuis dus vóór de eerste echte klanten.
- Kosten: Pages Functions vallen onder het gratis plan van Cloudflare (dagelijkse limiet op aanvragen). Per bezoek is er één aanvraag.
