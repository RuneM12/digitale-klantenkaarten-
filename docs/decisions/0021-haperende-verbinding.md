# 0021 – Klantenpagina probeert zelf opnieuw bij een haperende verbinding

**Status:** voorgesteld (28 december 2026)

**Probleem**

Een klant tikte in de winkel op "Stempel aanvragen". De aanvraag vertrok, maar kwam nooit aan. De pagina had geen tijdsgrens en bleef op "Bezig…" staan. Pas ruim twee minuten later kwam een tweede aanvraag wel binnen. In de logs werkte de verbinding van die gsm vijf seconden na de eerste tik alweer.

**Beslissing**

- De zaak laden, de kaart laden en een stempel aanvragen krijgen een grens per poging (4, 5 en 7 seconden) en proberen het daarna vanzelf opnieuw, in totaal drie keer.
- Vanaf de tweede poging staat op de knop "Trage verbinding, nog even…". Lukt het na ongeveer 17 seconden nog niet, dan krijgt de klant een duidelijke foutmelding en kan hij opnieuw tikken.
- Een tweede poging geeft geen dubbele aanvraag: `request_stamp` geeft een aanvraag die nog openstaat gewoon terug.

**Grenzen**

- Aanmelden en feedback versturen proberen niet zelf opnieuw. Die zijn niet veilig om twee keer te versturen.
- Zonder internet blijft een stempel aanvragen onmogelijk. De kassa kan de klant dan zelf opzoeken en stempels geven.
