# 0022 – De volledige aanbieding op de voorkant van de Apple-kaart

**Status:** voorgesteld (28 december 2026)

**Probleem**

Een tik op de melding opent de Wallet-kaart. Dat bepaalt Apple, en het is niet aan te passen ([0009](0009-aanbieding-zichtbaar.md)). Op de voorkant stond enkel de titel in een klein veld, de uitleg stond op de achterkant. Klanten zagen de aanbieding dus niet.

**Beslissing**

- Zolang een aanbieding loopt, staat ze volledig op de voorkant van de Apple-kaart: einddatum, titel en bericht, op de plaats van de stempelrij. Het aantal stempels blijft bovenaan de kaart staan. Daarna komt de stempelrij vanzelf terug.
- We tekenen de tekst in de afbeelding. Een storeCard toont alle tekstvelden op één regel en kapt lange tekst af. De volledige tekst blijft ook als gewone tekst op de achterkant staan, onder andere voor VoiceOver.
- De einddatum staat ook vooraan in de melding: "T/m 28 december: 20 % korting: …".
- Onder de kaart staat zolang een tegel naar de klantenpagina, met de aanbieding bovenaan (`featuredActions`, type `viewOffersRewards`, iOS 27 en later). Rechtstreeks van de melding naar de klantenpagina kan niet: Apple laat geen eigen link toe op een Wallet-melding. Een webmelding kan dat wel, maar op iPhone enkel als de klant de pagina eerst op zijn beginscherm zet.
- Lukt het tekenen niet, dan toont de kaart zoals vroeger de titel in een veld.

**Grenzen**

- Apple kiest de tekst en het icoon van de tegel ("View Offers and Rewards", in de taal van de iPhone).
- Emoji's staan wel in de melding, maar niet op de afbeelding.
- Google laat de indeling van een bericht niet aanpassen. Daar opent de klant het bericht bovenaan de kaart.
- Het lettertype (Inter, SIL Open Font License) komt van de webapp: `apps/web/public/fonts`.
