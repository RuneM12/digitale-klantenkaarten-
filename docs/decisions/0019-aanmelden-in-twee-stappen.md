# 0019 – Aanmelden in twee stappen

**Status:** voorgesteld (28 december 2026)

**Probleem**

Het aanmeldscherm legde stempels, Wallet en het welkomstcadeau tegelijk uit. De gegevens invullen moet eerst en vlot gaan.

**Beslissing**

- **Scherm 1:** enkel het formulier. Niets over stempels, Wallet of het cadeau; de stempelkaart zelf legt het sparen uit.
- **Scherm 2, na het aanmelden:** bovenaan waarom en hoe de kaart in Wallet komt, daaronder het cadeau met de voorwaarde dat de kaart in Wallet staat ([0013](0013-welkomstcadeau-kassa.md)).
- Scherm 2 blijft bij elk bezoek bovenaan staan tot de kaart in Wallet staat ([0017](0017-kaart-al-in-wallet.md)). Daarna toont de Wallet-kaart het cadeau.
- Webmeldingen bieden we enkel nog aan waar Wallet niet kan. Een browser kan ze blokkeren, en de Wallet-kaart geeft zelf meldingen.
- De verjaardag vraagt enkel dag en maand. In de databank staat altijd het jaar 2000.

**Grens**

Wie op zijn iPhone de kaart weer verwijdert, ziet het cadeau opnieuw staan, ook als hij het al kreeg. De kassa ziet wel juist of er nog een cadeau openstaat.
