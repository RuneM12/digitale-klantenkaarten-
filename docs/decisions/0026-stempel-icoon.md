# 0026 – Eigen stempel-icoon per zaak op de Apple Wallet-kaart

**Status:** voorgesteld (30 december 2026)

**Vraag van Rune:** per zaak een passend icoon in de stempelrij, in één verzorgde stijl.

**Beslissing**

- Er is een vaste set iconen: burger, steak, brood en croissant. In /admin → Huisstijl kiest de beheerder er één per zaak. Zonder keuze blijft het een vinkje.
- Rune koos de burger voor Lucky Meat en het brood voor Rune The Baker.
- Behaald: een vol rondje in de accentkleur, met het icoon in de hoofdkleur. Nog te sparen: een dun rondje met de omtrek van het icoon. De kleuren volgen altijd de huisstijl.
- Het sterretje bij een tussentijdse beloning staat rechtsboven aan het rondje, zodat het icoon zichtbaar blijft.
- De bron is `apps/web/src/lib/stampIcons.ts`. `scripts/stempel-iconen.mjs` zet die tekeningen om naar punten, omdat de edge function geen SVG kan tekenen.

**Een icoon toevoegen:** tekenen in `stampIcons.ts`, het script draaien en de naam toevoegen in `admin_set_branding` (nieuwe migratie).

**Grenzen:** de Google Wallet-kaart en de klantenpagina veranderen niet.
