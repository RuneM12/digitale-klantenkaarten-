# 0011 – Websiteknop bij de Wallet-kaart

**Status:** voorgesteld (26 december 2026)

**Probleem**

De links naar de website en de reviews stonden enkel op de achterkant van de Apple-kaart en bij de kaartgegevens van Google. Klanten zien ze daar niet. Bovendien kregen bestaande kaarten een gewijzigde link pas bij de volgende stempel of het volgende bericht.

**Beslissing**

- **Apple:** een tegel onder de open kaart via `featuredActions` (iOS 27 en later). We gebruiken het type `shop`.
- **Google:** een knop "Bezoek onze website" via `appLinkData`.
- De links op de achterkant blijven, voor oudere iPhones en voor de reviewlink.
- `daily-quote` werkt ook kaarten bij die ouder zijn dan de laatste wijziging aan de zaak. Het beheer roept die functie al aan na het bewaren.

**Grenzen**

- Apple kiest zelf de titel en het icoon van de tegel. Er bestaat geen type voor "website" of "review". Daarom staat de reviewlink niet als tegel op de kaart.
- iOS 26 en ouder tonen geen tegel, enkel de link op de achterkant.

**Alternatief**

Een link in een veld op de voorkant: Apple maakt die niet tikbaar.
