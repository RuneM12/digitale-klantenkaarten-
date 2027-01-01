# 0028 – Kaart met foto, emoji-stempels en QR-code, en een scanner aan de kassa

**Status:** voorgesteld (1 januari 2027)

**Probleem**

De klant vroeg zelf een stempel aan via het bordje en de kassa keurde die goed. Rune wil dat de klant bij elk bezoek gewoon zijn kaart toont: de zaak scant de QR-code, komt direct bij de klant en geeft de stempels. De kaart krijgt ook een nieuwe indeling: foto bovenaan, daaronder de stempels, daaronder de QR-code.

**Beslissing**

- **QR-code op elke kaart**, vanaf het aanmaken, in Apple Wallet, Google Wallet en op de klantenpagina. Eronder staat "Powered by Loyaal".
- **Inhoud van de code:** `/k/<klantnummer>`, het willekeurige nummer uit de database. Geen naam of e-mailadres. Enkel de zaak van die klant kan er iets mee: de database weigert anderen (Row Level Security). Stempels geven blijft een handeling van de ingelogde zaak.
- **Scanner:** "Scan klant" staat bovenaan de kassa. Gescand met de gewone camera van de gsm opent de link Klantenbeheer, of een neutrale uitleg voor wie niet ingelogd is. Safari op iPhone kan zelf geen QR-codes lezen, daarom de bibliotheek `qr-scanner`.
- Heeft de klant ook zelf al een stempel aangevraagd, dan keurt de scan die aanvraag goed in plaats van dubbel te geven.
- **Nieuwe indeling per zaak:** ze gaat aan zodra de beheerder in Huisstijl een kaartfoto instelt (`branding.card_photo_url`). Erbij kiest hij een emoji (`branding.stamp_emoji`). Zonder foto blijft de getekende stempelrij ([0026](0026-stempel-icoon.md)).
- **Blijft bestaan:** zelf aanvragen via het bordje, klant opzoeken op naam en "klant geen wifi" ([0023](0023-klant-geen-wifi.md)).

**Waarom emoji**

Onder een foto laat Apple enkel tekst toe. De 36 getekende iconen zijn beelden en kunnen daar dus niet staan. Bij meer dan 12 stempels past de rij niet meer en staat er "🍔 14 van 20".

**Grenzen**

- Google bepaalt zelf waar de foto staat. De volgorde is daar dus niet exact dezelfde als op een iPhone.
- Loopt er een aanbieding, dan vervangt ze op de Apple-kaart tijdelijk de foto.
- Een schermafdruk van de QR-code werkt ook. Dat kan enkel stempels op die klant zijn kaart opleveren, en de daglimiet blijft gelden.
- De scanner heeft internet en toelating voor de camera nodig.

**Online zetten**

1. Migratie `kaart_met_foto`.
2. Functies `apple-wallet` (zonder JWT-controle), `customer-wallet`, `wallet-sync`, `daily-quote` en `send-message`.
3. Webapp (merge).
4. `merchants.updated_at` aanraken en `daily-quote` aanroepen, zodat bestaande kaarten de QR-code krijgen. Dat geeft geen melding.
5. Per zaak in Huisstijl een foto en emoji kiezen.

De webapp komt na de functies, maar vóór stap 4: anders staat er een code op de kaart die de kassa nog niet kan lezen.
