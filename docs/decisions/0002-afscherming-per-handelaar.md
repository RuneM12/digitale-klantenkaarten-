# 0002 – Eén database, afgeschermd per handelaar

**Datum:** 20 december 2026 · **Status:** aanvaard

## Beslissing

Alle handelaars delen één database. Elke tabel met klantgegevens heeft een kolom `merchant_id`. **Row Level Security** (RLS) in Postgres bepaalt per rij wie ze mag zien of wijzigen:

- Een ingelogde eigenaar ziet enkel rijen van de zaak waaraan hij gekoppeld is (`merchant_members`).
- De platformbeheerder ziet alles, maar enkel na tweestapsverificatie.
- Niet-ingelogde bezoekers zien niets.

De controlefuncties staan in een apart schema `private` dat niet via de API bereikbaar is.

## Waarom

- De regel zit in de database zelf. Een fout in de webapp kan dus geen gegevens van een andere zaak lekken.
- Een nieuwe handelaar toevoegen is één rij, geen nieuwe installatie.

## Hoe we het controleren

`supabase/tests/database/01_afscherming_handelaars.test.sql` maakt twee zaken aan en controleert dat A niets van B kan lezen, wijzigen of toevoegen. Elke nieuwe tabel krijgt zo'n test. De tests draaien automatisch bij elke pull request.

## Alternatief

Een aparte database per handelaar: sterkere scheiding, maar veel duurder en moeilijker te onderhouden. Niet nodig op deze schaal.
