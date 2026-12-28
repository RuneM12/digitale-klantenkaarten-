# 0017 – Walletknop verbergen als de kaart al in Wallet staat

**Status:** voorgesteld (27 december 2026)

**Probleem**

De klantenpagina bleef "Blijf op de hoogte" met de knop "Toevoegen aan Wallet" tonen, ook als de klant de kaart al had.

**Beslissing**

- Staat de kaart in Wallet, dan verdwijnt het hele blok. De Wallet-kaart geeft zelf al meldingen. Staan er ook webmeldingen aan, dan blijft enkel de regel om ze uit te zetten.
- **Apple:** we kijken of een iPhone de kaart registreerde (`apple_registrations`), niet of iemand op de knop tikte. Wie op "Annuleer" tikt, houdt dus de knop. Wie de kaart verwijdert, krijgt de knop terug.
- **Google:** we vragen Google zelf of de kaart bewaard is (`hasUsers`), en enkel bij klanten die ooit een kaart aanvroegen.
- Lukt het nakijken niet, dan blijft de knop staan.

**Grens**

Zet een klant op zijn iPhone automatische updates voor de kaart uit, dan kan de registratie wegvallen. De knop komt dan terug, hoewel de kaart er nog is.
