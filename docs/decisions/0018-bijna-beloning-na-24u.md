# 0018 – "Bijna aan uw beloning" pas 24 uur na de laatste stempel

**Status:** voorgesteld (27 december 2026)

**Probleem**

De melding "Nog 1 stempel tot 5 % korting" kwam enkele seconden na de stempel, terwijl de klant nog aan de kassa stond. Een dag later is ze een reden om terug te komen.

**Beslissing**

- `wallet-sync` verstuurt "bijna" niet meer meteen, maar zet het tijdstip in `customer_notify_state.near_due_at`: 24 uur na de stempel.
- Elke 10 minuten (pg_cron, `private.queue_near_rewards`) roept de database `wallet-sync` aan voor wie aan de beurt is. De tekst volgt de stand op dat moment.
- Krijgt de klant intussen nog een stempel, dan begint de 24 uur opnieuw. Verdient hij de beloning, dan vervalt de melding.
- "Gefeliciteerd, u verdiende …" blijft meteen vertrekken, en de kaart zelf toont de nieuwe stand ook meteen.
- Geldt voor alle zaken. Een instelling per zaak kan later.

**Grenzen**

- De melding kan tot 10 minuten later komen dan 24 uur.
- Lukt versturen een dag lang niet, dan vervalt ze.

**Online zetten**

1. Migratie `bijna_beloning_na_24u`.
2. Functie `wallet-sync` (met JWT-controle). In deze volgorde: de functie leest de nieuwe kolom.
