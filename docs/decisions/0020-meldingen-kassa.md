# 0020 – Meldingen in de kassa en Wallet-stand per klant

**Status:** voorgesteld (28 december 2026)

**Probleem**

De kassa zag enkel stempelaanvragen. Een nieuwe klant, een verdiende korting of een lopende aanbieding viel niet op, en nergens stond of een klant zijn kaart in Wallet heeft.

**Beslissing**

- Bovenaan de kassa komt een kaart "Meldingen", zonder geluid (Runes keuze; enkel een stempelaanvraag piept): nieuwe aanmeldingen, verdiende beloningen (bv. korting) en welkomstcadeaus die nog openstaan. "Gezien" haalt ze weg op dat toestel; na 24 uur verdwijnen ze vanzelf.
- Een aanbieding gaat naar alle klanten tegelijk. Die staat daarom als vaste balk in de kassa zolang ze loopt, in plaats van één melding per klant.
- In de wachtrij, bij "Klant opzoeken", in de klantenlijst en op de klantfiche staat of de kaart in Wallet zit.
- **Apple:** de registratie van de iPhone telt ([0017](0017-kaart-al-in-wallet.md)). **Google:** `customer-wallet` bewaart het antwoord van Google telkens de klant zijn pagina opent.
- De kassa vraagt de meldingen elke 15 seconden op.

**Grenzen**

- De meldingen verschijnen enkel als de kassa open staat. Meldingen met een gesloten kassa bestaan enkel voor stempelaanvragen ([0010](0010-melding-nieuwe-aanvraag.md)).
- Een Google-kaart die na het toevoegen nooit nagevraagd is, staat als "niet bevestigd". Verwijdert de klant de kaart uit Google Wallet, dan ziet de kassa dat pas na zijn volgende bezoek aan de pagina.
