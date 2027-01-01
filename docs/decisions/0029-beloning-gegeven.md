# 0029 – Kortingen en cadeaus blijven in de kassa staan tot ze gegeven zijn

**Status:** voorgesteld (1 januari 2027)

**Probleem**

Een verdiende beloning stond in de kassa tussen de andere meldingen ([0020](0020-meldingen-kassa.md)). "Gezien" haalde ze weg zonder dat ze gegeven was, en na 24 uur verdween ze vanzelf. Inwisselen kon enkel na het opzoeken of scannen van de klant. Na het inwisselen verdween de beloning van de voorkant van de Wallet-kaart, maar het laatste bericht bleef "U verdiende 5 % korting. Toon uw kaart aan de kassa."

**Beslissing**

- De kassa toont een kaart "Nog te geven" met alle openstaande beloningen, losse cadeaus en welkomstcadeaus, nieuwste eerst. Een regel verdwijnt enkel met "Gegeven". Omdat dat niet terug te draaien is, vraagt de knop één bevestiging.
- "Gegeven" gebruikt de bestaande functies `redeem_reward` en `give_welcome_gift`, dus het staat in het logboek en de Wallet-kaart wordt vanzelf bijgewerkt.
- "Meldingen" toont enkel nog nieuwe klanten en de lopende aanbieding.
- `wallet-sync` haalt na het inwisselen ook het oude bericht over de beloning van de kaart, zonder melding. Apple: `last_message` wordt leeg (`""`), en dan staat er geen `changeMessage` bij. Google: het bericht wordt uit `messages` gehaald. Berichten van de zaak zelf blijven staan.

**Grenzen**

- De kassa haalt de lijst elke 15 seconden op, en meteen na elke actie op dat toestel. Met een gesloten kassa komt er geen melding.
- De lijst toont de 200 nieuwste beloningen en de 200 nieuwste welkomstcadeaus.
- De melding die al op het scherm van de gsm stond, kan het systeem niet intrekken.

**Online zetten**

1. Functies `apple-wallet` (zonder JWT-controle) en daarna `wallet-sync`, in die volgorde: de nieuwe `wallet-sync` schrijft een lege `last_message` en enkel de nieuwe `apple-wallet` zet daar geen melding bij.
2. Webapp (merge). Geen migratie nodig.
