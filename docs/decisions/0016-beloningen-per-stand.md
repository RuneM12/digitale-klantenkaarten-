# 0016 – Meerdere beloningen op één kaart, en stempels volgens het bedrag

**Status:** voorgesteld (27 december 2026)

**Probleem**

Lucky Meat wil een welkomstburger, 5 % korting bij 5 stempels en 10 % bij 10 stempels, met 1 stempel per € 25. De kaart kende maar één beloning en de kassa koos zelf het aantal stempels.

**Beslissing**

- Een zaak heeft 1 tot 5 beloningen (`rewards`). De hoogste hoort altijd bij de volle kaart; daarna begint de kaart op 0 en loopt het overschot door.
- Elke verdiende beloning is een eigen rij in `customer_rewards`, met haar naam van toen. De kassa wisselt ze apart in. Inwisselen kost geen stempels.
- `merchants.euro_per_stamp`: de kassa tikt het bedrag in en de database rekent de stempels uit (enkel volle schijven). Het bedrag staat in `visits.amount` en in het logboek. Leeg = de kassa kiest zelf het aantal.
- De beheerder stelt alles in via /admin → Huisstijl (`admin_set_rewards`), ook het welkomstcadeau uit [0013](0013-welkomstcadeau-kassa.md).
- De Wallet-kaart toont wat klaarstaat of wat de volgende beloning is, en een ster bij de stempels die iets opleveren (Apple).

**Grenzen**

- Een aankoop onder het bedrag per stempel geeft niets en wordt niet bewaard.
- Of twee kortingen samen mogen, beslist de zaak aan de kassa. Het systeem past de korting niet zelf toe.
- Een correctie geeft geen beloning (vervangen door [0025](0025-correctie-geeft-beloning.md)), en dezelfde stand geeft per kaart maar één keer een beloning.
- Het aankoopbedrag is een persoonsgegeven: vermelden in de privacyverklaring.

**Online zetten**

1. Migraties `welkomstmail`, `welkomstcadeau` en `beloningen_per_stand`, in die volgorde. Als `welkomstmelding` (0015) ook meegaat: vóór `beloningen_per_stand`.
2. Functies `apple-wallet` (zonder JWT-controle), `customer-wallet`, `wallet-sync`, `daily-quote` en `send-message`.
3. Daarna pas de webapp (merge): die leest de nieuwe kolommen.
4. `daily-quote` één keer per zaak aanroepen, zodat bestaande kaarten mee veranderen.
