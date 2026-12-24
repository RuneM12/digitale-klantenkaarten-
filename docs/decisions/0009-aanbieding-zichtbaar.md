# 0009 – De aanbieding zichtbaar in en na de melding

**Status:** voorgesteld (24 december 2026)

**Probleem**

Een klant kreeg een melding en kwam na een tik op zijn stempelkaart terecht. De aanbieding stond daar enkel op de achterkant (iPhone) of helemaal niet (klantenpagina).

**Beslissing**

- **In de melding** staat de tekst van de zaak zelf: titel en bericht. Op de iPhone geeft maar één veld van de kaart een melding, zodat iOS altijd die tekst toont.
- **Na de tik** staat de aanbieding op de voorkant van de Apple-kaart ("NIEUWS T/M 26 DEC", in plaats van de beloning) en met de volledige tekst bovenaan de achterkant. Op de klantenpagina staat ze bovenaan, enkel voor klanten van die zaak.
- De zaak kiest hoelang een bericht zichtbaar blijft: vandaag, 3 dagen (standaard), 1 week of 2 weken. Bij Google verdwijnt het vanzelf (`displayInterval`), bij Apple haalt de ochtendtaak `daily-quote` het weg.

**Grenzen**

- Apple en Google openen na een tik altijd de Wallet-kaart. Dat kan niet anders ingesteld worden.
- Google bepaalt zelf hoe de Wallet-melding eruitziet. Bovenaan de kaart staat dan een knop om het bericht te lezen. Webmeldingen tonen wel altijd titel en tekst.
- Een vergrendeld scherm toont vaak enkel het begin van een lange tekst.
