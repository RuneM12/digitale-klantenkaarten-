# 0012 – Welkomstmail per zaak

**Status:** voorgesteld (27 december 2026)

**Probleem**

Een nieuwe klant hoorde na het aanmelden niets meer van de zaak. Lucky Meat wil hem verwelkomen en belooft een gratis entrecôte burger bij de eerste aankoop.

**Beslissing**

- Tekst per zaak in `merchant_welcome_mail`, met `{{voornaam}}` en `{{zaak}}`. Naam, kleuren en logo komen uit `merchants`. Lucky Meat is de eerste zaak met een tekst.
- Standaard uit. Enkel de platformbeheerder zet ze aan, in /admin → Uw zaken. Het vinkje verschijnt enkel bij zaken met een tekst.
- De mail vertrekt wanneer de klant op "Toevoegen aan Wallet" tikt (nieuwe rij in `wallet_passes`), niet al bij het registreren.
- Eén mail per klant, ook met een Google- én een Apple-kaart (`welcome_mails`). Klanten die hun kaart al hadden vóór het aanzetten, krijgen niets.
- Verzenden via Resend (serverfunctie `welcome-mail`). Bij een tijdelijke fout drie pogingen; daarna staat de fout in `welcome_mails.last_error`.
- Een voornaam die op een link lijkt, wordt vervangen door "klant". Anders kan iemand via ons spam sturen naar andermans adres.

**Grenzen**

- De mail vertrekt bij de tik op de knop, dus ook als de klant de kaart daarna niet bewaart. De welkomstmelding wacht wel op het bewaren, zie [0015](0015-welkomstmelding-wallet.md).
- Zonder e-mailadres (het veld is niet verplicht) vertrekt er geen mail.
- De mail bevestigt de aanmelding. Voor latere reclamemails is een aparte toestemming nodig; die vragen we nog niet.
- Het welkomstcadeau aan de kassa staat los van de mail, zie [0013](0013-welkomstcadeau-kassa.md).

**Online zetten**

1. Domein bevestigen in Resend en de secrets `RESEND_API_KEY` en `MAIL_FROM` zetten in Supabase.
2. Migratie `welkomstmail` toepassen en `welcome-mail` deployen (met JWT-controle).
3. Vinkje aanzetten in /admin.
