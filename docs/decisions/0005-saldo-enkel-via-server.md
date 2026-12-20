# 0005 – Saldo's enkel via serverfuncties

**Datum:** 20 december 2026 · **Status:** aanvaard

## Beslissing

De kolommen `stamp_balance` en `points_balance` en de tabellen `visits` en `adjustments` zijn vanuit de webapp **alleen leesbaar**. Stempels en punten toekennen, inwisselen en corrigeren gebeurt in serverfuncties (vanaf stap 2).

## Waarom

- Een klant of een slimme gebruiker kan zijn saldo niet zelf ophogen via de browser.
- Elke wijziging laat een spoor na (bezoek of correctie met reden), zodat het saldo altijd te herberekenen en te controleren is.

## Hoe

Postgres-rechten per kolom: de app mag bij klanten enkel naam, contactgegevens, verjaardag, notitie en labels wijzigen. Een test controleert dat een rechtstreekse saldowijziging geweigerd wordt.
