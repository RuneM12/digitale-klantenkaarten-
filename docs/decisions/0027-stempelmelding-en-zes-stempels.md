# 0027 – Eén melding per stempelbeurt, zin onder de stempels, zes stempels en losse cadeaus

**Status:** voorgesteld (30 december 2026)

**Probleem**

De klant kreeg enkel een melding bij een beloning, niet bij een gewone stempel. Op de kaart stond niet in één zin hoeveel stempels nog nodig zijn en waarvoor. Het aantal stempels per kaart lag vast op 10, en een correctie kon de kaart niet vol maken.

**Beslissing**

- **Melding bij stempels:** `wallet-sync` meldt meteen "1 stempel erbij! Nog 3 stempels voor een gratis zuurdesembrood." Meerdere stempels tegelijk geven één melding ("3 stempels erbij!"). Verdient de klant er een beloning mee, dan gaat die ene melding daarover. Aftrekken geeft geen melding. Geldt voor alle zaken.
- De herinnering na 24 uur ([0018](0018-bijna-beloning-na-24u.md)) blijft bestaan.
- **Nooit dubbel:** `wallet-sync` werkt `customer_notify_state` enkel bij als de stand nog dezelfde is als gelezen. Bij twee gelijktijdige aanroepen meldt er maar één; de andere kijkt opnieuw.
- **Zin onder de stempels:** zaken met één beloning krijgen de zin op de afbeelding van de Apple-kaart, en in dezelfde woorden op de Google-kaart en de klantenpagina. Zaken met meerdere beloningen (Lucky Meat) houden hun kaart zoals ze is.
- **Zes stempels:** Rune The Baker gaat van 10 naar 6 en nieuwe zaken starten met 6. In Huisstijl is het aantal per zaak aan te passen (1 tot 30): het is het aantal bij de laatste beloning.
- Wie bij een kortere kaart al genoeg stempels heeft, krijgt zijn beloning en houdt het overschot.
- **Altijd toevoegen op de klantfiche:** stempels bijtellen kan ook voorbij de volle kaart en los van de daglimiet (vervangt die grens uit [0025](0025-correctie-geeft-beloning.md)). Een los cadeau geven kan met `give_customer_gift`: een rij in `customer_rewards` zonder aantal stempels.

**Grenzen**

- Google toont hoogstens 3 meldingen per kaart per 24 uur.
- De iPhone meldt enkel als de tekst verandert. Twee keer na elkaar exact dezelfde tekst (stempel aftrekken en opnieuw geven) geeft dus één melding.
- Loopt er een aanbieding, dan staat die op de plaats van de stempelrij en de zin. Het aantal staat dan in de velden.
- Een kaart die via de klantfiche vol raakte, gaat niet terug door stempels af te trekken.

**Online zetten**

1. Migratie `zes_stempels_en_cadeaus`.
2. Functies `apple-wallet` (zonder JWT-controle), `wallet-sync`, `daily-quote`, `customer-wallet` en `admin-create-merchant`.
3. Webapp (merge).
4. `daily-quote` één keer aanroepen voor Rune The Baker, zodat bestaande kaarten mee veranderen. Dat geeft geen melding.
