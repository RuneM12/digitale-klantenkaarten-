# 0013 – Welkomstcadeau zichtbaar aan de kassa

**Status:** voorgesteld (27 december 2026)

**Probleem**

Lucky Meat belooft een gratis entrecôte burger bij de eerste aankoop, maar het personeel zag niet wie er recht op heeft of hem al kreeg.

**Beslissing**

- Het cadeau staat per zaak in `merchants.welcome_gift`; leeg = geen cadeau. Instellen in /admin → Huisstijl, zie [0016](0016-beloningen-per-stand.md).
- De klant krijgt het tegoed zodra hij zich aanmeldt, ook zonder e-mailadres of Wallet-kaart. (Aangepast op 28 december 2026 op vraag van Rune; eerst was een Wallet-kaart nodig.) Een Wallet-kaart toevoegen geeft geen tweede cadeau.
- De kassa toont het in de wachtrij, bij "Klant opzoeken", in de klantfiche en in de melding na het goedkeuren. Het blijft staan tot iemand op "Meegegeven" tikt, zodat vergeten geen tegoed kost.
- Geven komt als "Ingewisseld" in het logboek, met de medewerker erbij.

**Grenzen**

- Klanten die al aangemeld waren vóór het cadeau er was, krijgen er geen.
- Wie zich opnieuw registreert met een ander e-mailadres, of zonder, kan een tweede cadeau krijgen.
- "Bij een aankoop" controleert het personeel zelf; het systeem blokkeert niets.
