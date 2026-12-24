# 0008 – Klantenpagina per zaak instelbaar

**Status:** aanvaard (24 december 2026)

**Beslissing**

- Na het scannen ziet de klant eerst een pagina met omslagfoto, rond logo, naam, slogan en maximaal vijf knoppen: sparen, menu, wifi, anonieme feedback en Google-review. De stempelkaart zit achter de knop Sparen.
- De platformbeheerder stelt dit per zaak in via `/admin` → **Klantenpagina**. Foto, knoppen, menulink en wifi staan in `merchants.customer_page`. Logo, slogan en reviewlink blijven in `merchants.branding`, omdat de Wallet-kaart ze ook gebruikt.
- Een knop zonder link of gegevens blijft verborgen. Sparen kan niet uit, anders geraakt niemand bij zijn kaart.
- Staat er nog een aanvraag open aan de kassa, dan opent meteen de stempelkaart met het nummer.

**Anonieme feedback**

Tabel `feedback` bewaart enkel het bericht en de datum. Geen klant, geen login en geen uur, want een uur is te koppelen aan een bezoek. Daarom geldt de rem op misbruik per zaak (100 berichten per dag) en niet per persoon.

**Wifi**

Het wachtwoord is zichtbaar voor iedereen met de link. Enkel geschikt voor een apart gastnetwerk; het beheerscherm zegt dat ook. Staat de knop uit, dan verlaat het wachtwoord de server niet.

**Keerzijde**

Een vaste klant tikt één keer extra voor hij een stempel kan vragen.
