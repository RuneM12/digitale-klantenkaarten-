# 0008 – Klantenpagina per zaak instelbaar

**Status:** aanvaard (24 december 2026)

**Beslissing**

- Na het scannen ziet de klant eerst een pagina met omslagfoto, rond logo, naam, slogan en maximaal vijf knoppen: sparen, menu, wifi, anonieme feedback en Google-review. De klantenkaart zit achter de knop Sparen.
- De platformbeheerder stelt dit per zaak in via `/admin` → **Klantenpagina**. Foto, knoppen, menulink en wifi staan in `merchants.customer_page`. Logo, slogan en reviewlink blijven in `merchants.branding`, omdat de Wallet-kaart ze ook gebruikt.
- Een knop zonder link of gegevens blijft verborgen. Sparen kan niet uit, anders geraakt niemand bij zijn kaart.
- Een vaste klant ziet bij elke scan eerst deze pagina, met zijn stand in de eerste knop ("Mijn klantenkaart, 8 van 10 stempels"). Dat geldt ook als de zaak sparen lager in de volgorde zette (beslist door Rune, 26 december 2026).
- Staat er nog een aanvraag open aan de kassa, dan toont die eerste knop het nummer. Tot 26 december opende dan meteen de stempelkaart.
- De knop heet "Mijn klantenkaart" en niet "stempelkaart", omdat de kaart ook dient voor meldingen en aanbiedingen (beslist door Rune, 27 december 2026). Een nieuwe klant ziet standaard "Maak mijn digitale klantenkaart aan", op de eerste knop en onder het formulier.

**Anonieme feedback**

Tabel `feedback` bewaart enkel het bericht en de datum. Geen klant, geen login en geen uur, want een uur is te koppelen aan een bezoek. Daarom geldt de rem op misbruik per zaak (100 berichten per dag) en niet per persoon.

**Wifi**

Het wachtwoord is zichtbaar voor iedereen met de link. Enkel geschikt voor een apart gastnetwerk; het beheerscherm zegt dat ook. Staat de knop uit, dan verlaat het wachtwoord de server niet.

**Keerzijde**

Een vaste klant tikt één keer extra voor hij een stempel kan vragen.
