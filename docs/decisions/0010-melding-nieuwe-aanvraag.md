# 0010 – Melding aan de zaak bij elke nieuwe aanvraag

**Status:** voorgesteld (25 december 2026)

**Probleem**

De kassa toonde nieuwe aanvragen enkel zolang de pagina open stond. Wie iets anders deed op de computer of zijn gsm in de zak had, miste ze.

**Beslissing**

- Optie per zaak, standaard uit. Enkel de platformbeheerder zet ze aan of uit, in /admin → Uw zaken (`merchants.request_push`). Staat ze uit, dan is de knop in de kassa weg en vertrekt er niets, ook niet naar toestellen die al aangemeld waren.
- Webmeldingen via de browser, zonder app. De zaak zet ze per toestel één keer aan in de kassa. De browser vraagt daarvoor verplicht toestemming; vanzelf aanzetten kan niet.
- De melding toont enkel het volgnummer, de voornaam en de zaak. Een tik opent de kassa.
- Elke aanvraag geeft één melding per toestel. Na 10 minuten vervalt ze, net als de aanvraag.
- Afmelden zet de meldingen op dat toestel uit, en wie geen toegang meer heeft tot de zaak krijgt er geen meer.
- De handelaarsapp heeft een eigen service worker-bereik (`/app`), los van de klantenpagina.

**Grenzen**

- iPhone en iPad: enkel na "Zet op beginscherm" (iOS 16.4 of nieuwer).
- Computer: de browser moet draaien (de pagina zelf mag dicht zijn). Een uitgeschakelde computer of "niet storen" toont niets.
- Met medewerkers en pincode geldt de melding voor het toestel, niet per medewerker.

**Alternatief**

E-mail of sms per aanvraag: te traag of te duur voor iemand die aan de kassa staat te wachten.
