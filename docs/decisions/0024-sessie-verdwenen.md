# 0024 – Klantenpagina overleeft een verdwenen sessie

**Status:** voorgesteld (28 december 2026)

**Probleem**

Een klant met een iPhone SE kreeg bij het aanmaken van de kaart "permission denied for function customer_register". Volgens de logs had de gsm bij het openen een anonieme sessie gekregen, maar was die twee minuten later niet meer meegestuurd. Na herladen lukten het registreren en de Wallet-kaart wel. Waarom de sessie weg was, staat niet in de logs; gewiste browseropslag is de waarschijnlijkste verklaring.

**Beslissing**

- De sessie van de klant staat in de browseropslag en ook in het geheugen van de open pagina. Is de opslag leeg, dan gebruikt de pagina de kopie en zet ze die terug.
- Is er bij het registreren toch geen sessie, dan maakt de pagina eerst een nieuwe.
- Een technische weigering van de database toont "Uw sessie is verlopen. Herlaad de pagina en probeer het opnieuw." in plaats van Engelse tekst.

**Grenzen**

- De kopie verdwijnt bij het sluiten of herladen van de pagina. Daarna helpt de toestelcookie (0014).
