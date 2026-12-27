# 0015 – Welkomstmelding via de Wallet-kaart

**Status:** voorgesteld (27 december 2026)

**Probleem**

De welkomstmail bereikt enkel klanten met een e-mailadres. Lucky Meat wil elke nieuwe klant meteen op zijn gsm verwelkomen en naar een eerste aankoop leiden.

**Beslissing**

- Titel en tekst per zaak in `merchant_welcome_push`, standaard uit. Enkel de platformbeheerder zet ze aan, in /admin → Uw zaken. Staat los van de welkomstmail.
- De melding vertrekt pas als de kaart echt bewaard is. Apple: wanneer de iPhone zich registreert, plus 5 seconden. Google: via de callback op de kaartsoort (`wallet-welcome`).
- Eén melding per klant, ook met een Google- én een Apple-kaart (`welcome_pushes`). Wie zijn kaart al had vóór het aanzetten, krijgt niets. Mislukt het versturen, dan mag een volgende oproep opnieuw proberen.
- De handtekening van Google controleren we niet. Een valse oproep kan enkel de ene melding uitlokken die de klant toch zou krijgen, en Google weigert ze als de kaart niet bewaard is.

**Grenzen**

- Google garandeert de callback niet. Komt hij niet aan, dan krijgt die klant geen melding.
- De klant moet meldingen voor zijn Wallet-kaart toelaten. Op de iPhone toont Apple het bericht als wijziging van de kaart; de tekst blijft op de achterkant staan.
- Google telt deze melding mee in zijn daglimiet per kaart.

**Online zetten**

1. Migratie `welkomstmelding` toepassen (na `welkomstmail`).
2. `wallet-welcome` deployen zónder JWT-controle, daarna `apple-wallet` (ook zonder) en `customer-wallet`.
3. Vinkje aanzetten in /admin. De kaartsoort bij Google krijgt de callback vanzelf bij de volgende klant die op de knop tikt.
