# 0025 – Een correctie geeft ook de beloning

**Status:** voorgesteld (28 december 2026)

**Probleem**

Een klant van Lucky Meat ging via "Stempels corrigeren" van 1 naar 6 stempels. Ze kreeg geen 5 % korting en geen melding, want een correctie gaf bewust geen beloning ([0007](0007-medewerkers-met-pincode.md), [0016](0016-beloningen-per-stand.md)). De klantfiche in de kassa toonde ook niet bij welke stempels een beloning hoort.

**Beslissing**

- Stempels bijtellen via een correctie telt zoals stempels aan de kassa: wie een drempel passeert, verdient de beloning. De melding "Gefeliciteerd" volgt dan vanzelf uit `wallet-sync`.
- Stempels aftrekken laat een beloning van de huidige kaart vervallen als ze nog niet ingewisseld is en de klant er niet meer genoeg stempels voor heeft. Zo is een tikfout volledig terug te draaien.
- Een ingewisselde beloning blijft ingewisseld en komt op dezelfde kaart niet terug.
- De stempelkaart toont een cadeautje bij elke stempel met een beloning, ook als die al behaald is, en de klantfiche zegt welke beloning erbij hoort.

**Grenzen**

- Een correctie kan de kaart nog altijd niet vol maken: de laatste stempel gaat via de kassa.
- Correcties van vóór deze wijziging geven niet achteraf een beloning.

**Online zetten**

1. Migratie `correctie_geeft_beloning`.
2. Daarna de webapp (merge). Geen serverfuncties nodig.
