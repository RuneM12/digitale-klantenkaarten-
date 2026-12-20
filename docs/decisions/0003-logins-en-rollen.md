# 0003 – Logins en rollen

**Datum:** 20 december 2026 · **Status:** aanvaard

| Rol | Hoe inloggen | Mag |
|---|---|---|
| Platformbeheerder (Home by Five) | e-mail + wachtwoord + tweestapsverificatie (authenticator-app) | handelaars aanmaken, alles bekijken voor support |
| Eigenaar van een zaak | e-mail + wachtwoord; blijft ingelogd op de kassacomputer | alles binnen de eigen zaak |
| Medewerker (optie, vanaf stap 3) | pincode van 4 cijfers op de ingelogde kassacomputer | goedkeuren, inwisselen, corrigeren |
| Klant (vanaf stap 2) | geen wachtwoord; gsm wordt onthouden, herstel via e-mailcode | eigen kaart en toestemmingen |

## Keuzes in stap 1

- **Een zaak kan zich niet zelf registreren.** Een zaak krijgt een login doordat de beheerder ze aanmaakt in het beheerscherm. De eigenaar krijgt een uitnodigingsmail en kiest zelf zijn wachtwoord. Zo kent Home by Five nooit het wachtwoord van een handelaar.
- **Wachtwoorden:** minstens 10 tekens, met letters en cijfers.
- **Tweestapsverificatie voor de beheerder wordt afgedwongen in de database:** zonder bevestigde code ziet een beheerderslogin niets extra. Een gestolen wachtwoord alleen volstaat dus niet.
- **Nieuwe handelaar aanmaken** gebeurt in de serverfunctie `admin-create-merchant`, omdat een login aanmaken de geheime service-sleutel vraagt. Die sleutel staat nooit in de browser.
- **Medewerkers:** de tabel `staff` bestaat al, met de pincode enkel als hash. De pincode is nooit leesbaar vanuit de browser. Het pincodescherm volgt in stap 3.
- **Eigenaar kan de link (slug) van zijn zaak niet zelf wijzigen**, zodat gedrukte QR-bordjes blijven werken.

## Aanpassing stap 2 (20 december 2026)

Supabase kan anonieme logins (voor klanten, zie 0006) enkel toelaten als "registreren" aan staat. Daarom:

- **Registreren staat aan**, maar wie zich zelf met e-mail registreert, moet eerst zijn e-mailadres bevestigen.
- Zo'n account is geen lid van een zaak en geen beheerder, en ziet dus niets (Row Level Security).
- Toegang tot een zaak krijg je enkel via een uitnodiging van de beheerder.

Online instellen: **Authentication → Sign In / Providers**: "Allow new users to sign up" aan, "Confirm email" aan, "Allow anonymous sign-ins" aan.
