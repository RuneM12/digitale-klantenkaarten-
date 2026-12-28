# 0022 – Klantnummer en code op de Wallet-kaart

**Status:** voorgesteld (28 december 2026)

**Probleem**

Een stempel aanvragen lukt enkel als de gsm van de klant internet heeft. In de winkel valt dat soms weg ([0021](0021-haperende-verbinding.md)).

**Beslissing**

- Elke klant krijgt een vast klantnummer van zes willekeurige cijfers, uniek binnen de zaak.
- Het nummer staat met een QR-code op de Apple- en de Google-kaart. Die kaart opent ook zonder internet.
- De kassa tikt het nummer in bij "Klant opzoeken", scant het met een handscanner (die typt het nummer gewoon in) of met de camera. Daarna geeft ze meteen stempels.
- In de code staat enkel het nummer, geen naam of andere gegevens.
- "Stempel aanvragen" via de gsm blijft bestaan.

**Grenzen**

- De kassa zelf heeft altijd internet nodig, en de klant ook bij zijn eerste aanmelding.
- De stempels staan pas op de Wallet-kaart als de gsm van de klant weer verbinding heeft.
- Wie een foto van een kaart toont, spaart voor de eigenaar van die kaart. De kassa ziet de naam voor ze stempels geeft of iets inwisselt.
