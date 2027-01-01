# 0030 – Per zaak kiezen: zelf aanvragen, QR-code scannen of allebei

**Status:** voorgesteld (1 januari 2027)

**Probleem**

Sinds [0028](0028-kaart-met-foto-en-qr.md) staat er op elke kaart een QR-code die de zaak scant. Zelf een stempel aanvragen, met goedkeuring door de zaak, bleef daarnaast bestaan. Rune wil per zaak kiezen welke van de twee ze gebruikt.

**Beslissing**

- Kolom `merchants.stamp_method`: `request` (klant vraagt aan, zaak keurt goed), `scan` (zaak scant de QR-code) of `both` (allebei). Standaard `both`, zodat er voor bestaande zaken niets verandert.
- Instellen in /admin → Uw zaken → "Stempels geven", en meteen bij een nieuwe zaak. Enkel de platformbeheerder met tweestapsverificatie (`admin_set_stamp_method`).

| | Klant vraagt aan | Zaak scant | Allebei |
|---|---|---|---|
| Knop "Stempel aanvragen" | ja | nee | ja |
| QR-code op Wallet-kaart en klantenpagina | nee | ja | ja |
| "Scan klant" in de kassa | nee | ja | ja |
| Wachtrij in de kassa | ja | enkel als er nog iets openstaat | ja |
| Klant opzoeken op naam | ja | ja | ja |

- De database weigert een aanvraag bij `scan`, ook van een pagina die al openstond. Een aanvraag van net voor de wijziging kan de kassa nog goedkeuren.
- Na een wijziging krijgen de bestaande Wallet-kaarten de QR-code erbij of verdwijnt ze, zonder melding voor de klant.

**Grenzen**

- Iemand met een oude kaart (bv. gsm zonder internet) ziet de QR-code nog tot de kaart bijgewerkt is. Scannen met de gewone camera blijft dan werken.

**Online zetten**

1. Migratie `stempelmanier_per_zaak`. Eerst, want de functies en de webapp lezen de nieuwe kolom.
2. Functies `apple-wallet` (zonder JWT-controle), `customer-wallet`, `wallet-sync`, `daily-quote` en `send-message`.
3. Webapp (merge).
