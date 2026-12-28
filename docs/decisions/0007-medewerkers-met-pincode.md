# 0007 – Medewerkers met pincode (optie)

**Status:** aanvaard (stap 3, 20 dec 2026)

## Context
Rune wil dat elke medewerker een eigen login heeft, zodat de eigenaar ziet wie welke stempel gaf of corrigeerde. Veel kleine zaken hebben echter geen personeel. De kassacomputer blijft de hele dag ingelogd op de zaak.

## Beslissing
- Dit is een **optie per zaak** (`merchants.staff_mode`) en staat standaard **uit**. Met de optie uit werkt alles zoals in stap 2 en staat er "eigenaar" in het logboek.
- Met de optie aan meldt een medewerker zich aan de kassa aan met **naam + pincode** (4 tot 6 cijfers). Hij krijgt dan een **kassasessie**: een willekeurig token dat 12 uur geldig is. In de database wordt enkel de sha256-hash van dat token bewaard (`staff_sessions`).
- Elke actie aan de kassa (goedkeuren, weigeren, manueel stempels, inwisselen, corrigeren) stuurt het token mee. De database controleert het token en schrijft de medewerker bij de actie. Zonder geldige sessie wordt de actie geweigerd.
- Een medewerker is **kassier** of **beheerder**. Enkel een beheerder ziet het volledige logboek en beheert medewerkers en de optie. Een kassier ziet wel de geschiedenis van één klant in de klantfiche.
- Pincodes worden opgeslagen met bcrypt (`crypt` + `gen_salt('bf')`). Na 5 foute pogingen wordt de medewerker 5 minuten geblokkeerd.
- Medewerkers en de optie kunnen enkel via serverfuncties (`save_staff`, `set_staff_mode`) gewijzigd worden. Zo kan een kassier zichzelf geen beheerder maken. Met de optie aan moet er altijd minstens één actieve beheerder met pincode zijn.

## Correcties
- `adjust_stamps` telt stempels bij of trekt ze af, met een **verplichte reden** (minstens 3 tekens). Elke correctie komt in `adjustments` en dus in het logboek.
- Een correctie kan de kaart niet vol maken (het nieuwe saldo blijft onder het doel) en kan niet onder 0 gaan. Een beloning verdienen gaat altijd via een goedgekeurd bezoek (sinds [0025](0025-correctie-geeft-beloning.md) ook via een correctie).

## Gevolgen en alternatieven
- Een echte Supabase-login per medewerker (met e-mail) is zwaarder: e-mailadressen nodig en voortdurend in- en uitloggen op een gedeelde computer. Dat kozen we daarom niet.
- Vergeet de laatste beheerder zijn pincode, dan kan de platformbeheerder (Home by Five) de optie via SQL uitzetten of een nieuwe pincode instellen.
