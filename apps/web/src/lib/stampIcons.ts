// Stempel-iconen voor de Wallet-kaart, getekend op 100 x 100.
// Dit is de bron. De Wallet-kaart gebruikt een omgezette versie:
// na een wijziging `node scripts/stempel-iconen.mjs` draaien (maakt supabase/functions/_shared/stamp-icons.ts).
// Daarna de functie apple-wallet opnieuw online zetten. De database hoeft niet aangepast te worden.
//
// filled: hoofdkleur = currentColor, detailkleur = var(--detail). outline: enkel lijnen (kleur en dikte van buitenaf).

/** Groepen in het keuzescherm, in volgorde van tonen. */
export const STAMP_GROUPS = ["Eten en drinken", "Verzorging", "Sport en beweging", "Andere zaken"] as const;

/** label = de tekening, use = het soort zaak waarvoor ze bedoeld is. */
export type StampIcon = {
  label: string; use: string; group: (typeof STAMP_GROUPS)[number]; filled: string; outline: string;
};

export const STAMP_ICONS: Record<string, StampIcon> = {
  burger: {
    label: "Burger", use: "Burgerzaak", group: "Eten en drinken",
    filled: "<path fill='currentColor' d='M16 45C16 27 31 18 50 18S84 27 84 45Q84 48 81 48H19Q16 48 16 45Z'/><g fill='var(--detail)'><ellipse cx='37' cy='32' rx='3.6' ry='2.3' transform='rotate(-25 37 32)'/><ellipse cx='51' cy='27' rx='3.6' ry='2.3'/><ellipse cx='64' cy='33' rx='3.6' ry='2.3' transform='rotate(25 64 33)'/><ellipse cx='49' cy='38' rx='3.6' ry='2.3'/></g><path fill='none' stroke='var(--detail)' stroke-width='5.5' stroke-linecap='round' stroke-linejoin='round' d='M16 55Q22.5 50 28 55T39.5 55T51 55T62.5 55T74 55T84 55'/><rect x='15' y='60.5' width='70' height='9.5' rx='4.7' fill='currentColor'/><path fill='currentColor' d='M18 73.5H82Q83 84 72 84H28Q17 84 18 73.5Z'/>",
    outline: "<path d='M16 45C16 27 31 18 50 18S84 27 84 45Q84 48 81 48H19Q16 48 16 45Z'/><rect x='15' y='55' width='70' height='11' rx='5.5'/><path d='M18 73H82Q83 84 72 84H28Q17 84 18 73Z'/>",
  },
  steak: {
    label: "Steak", use: "Slager, grill", group: "Eten en drinken",
    filled: "<path fill='currentColor' d='M17 45C16 27 33 15 53 17C75 19 90 32 87 49C85 62 73 63 66 72C58 83 42 88 30 80C19 72 18 58 17 45Z'/><path fill='none' stroke='var(--detail)' stroke-width='4' d='M25 46C24 32 37 23 53 25C70 27 81 36 79 48C77 57 67 58 60 67C53 76 42 79 34 73C26 67 26 56 25 46Z'/><path fill='none' stroke='var(--detail)' stroke-width='7' stroke-linecap='round' stroke-linejoin='round' d='M37 37Q48 42 61 36M48 40Q49 52 42 63'/>",
    outline: "<path d='M17 45C16 27 33 15 53 17C75 19 90 32 87 49C85 62 73 63 66 72C58 83 42 88 30 80C19 72 18 58 17 45Z'/><path d='M37 38Q48 43 61 37M48 41Q49 52 42 63'/>",
  },
  brood: {
    label: "Brood", use: "Bakker", group: "Eten en drinken",
    filled: "<g transform='rotate(-32 50 50)'><path fill='currentColor' d='M9 52C9 34 27 28 50 28S91 34 91 52C91 67 75 72 50 72S9 67 9 52Z'/><g fill='none' stroke='var(--detail)' stroke-width='5' stroke-linecap='round'><path d='M27 58Q27 45 36 38'/><path d='M45 60Q45 46 54 37'/><path d='M63 59Q63 46 72 40'/></g></g>",
    outline: "<g transform='rotate(-32 50 50)'><path d='M9 52C9 34 27 28 50 28S91 34 91 52C91 67 75 72 50 72S9 67 9 52Z'/><path d='M27 58Q27 45 36 38M45 60Q45 46 54 37M63 59Q63 46 72 40'/></g>",
  },
  croissant: {
    label: "Croissant", use: "Bakker, ontbijt", group: "Eten en drinken",
    filled: "<g transform='translate(0 3)'><g fill='currentColor' stroke='currentColor' stroke-width='1.5' stroke-linejoin='round'><path d='M43.5 51.1 L36.3 30.3 Q50.0 19.0 63.7 30.3 L56.5 51.1 Q50.0 49.0 43.5 51.1Z'/><path d='M58.5 50.8 L66.7 32.5 Q81.5 32.5 81.5 48.8 L69.9 56.6 Q65.1 52.0 58.5 50.8Z'/><path d='M30.1 56.6 L18.5 48.8 Q18.5 32.5 33.3 32.5 L41.5 50.8 Q34.9 52.0 30.1 56.6Z'/><path d='M71.9 57.9 L82.4 52.1 Q91.6 64.5 86.9 79.2 L85.9 79.0 Q81.7 65.8 71.9 57.9Z'/><path d='M14.1 79.0 L13.1 79.2 Q8.4 64.5 17.6 52.1 L28.1 57.9 Q18.3 65.8 14.1 79.0Z'/></g><g fill='none' stroke='var(--detail)' stroke-width='3.6' stroke-linecap='round'><path d='M43 34Q50 31 57 34'/><path d='M25 45Q28 40 33 38'/><path d='M75 45Q72 40 67 38'/></g></g>",
    outline: "<g transform='translate(0 3)'><path d='M43.5 51.1 L36.3 30.3 Q50.0 19.0 63.7 30.3 L56.5 51.1 Q50.0 49.0 43.5 51.1Z'/><path d='M58.5 50.8 L66.7 32.5 Q81.5 32.5 81.5 48.8 L69.9 56.6 Q65.1 52.0 58.5 50.8Z'/><path d='M30.1 56.6 L18.5 48.8 Q18.5 32.5 33.3 32.5 L41.5 50.8 Q34.9 52.0 30.1 56.6Z'/><path d='M71.9 57.9 L82.4 52.1 Q91.6 64.5 86.9 79.2 L85.9 79.0 Q81.7 65.8 71.9 57.9Z'/><path d='M14.1 79.0 L13.1 79.2 Q8.4 64.5 17.6 52.1 L28.1 57.9 Q18.3 65.8 14.1 79.0Z'/></g>",
  },
  ijsje: {
    label: "IJsje", use: "IJssalon", group: "Eten en drinken",
    filled: "<path fill='currentColor' d='M26 41C26 23 36 11 50 11S74 23 74 41C74 49 66 50 63 45C61 52 53 53 50 46C47 53 39 52 37 45C34 50 26 49 26 41Z'/><path fill='currentColor' d='M28 55Q50 62 72 55L54.5 87Q50 94 45.5 87Z'/><path fill='none' stroke='var(--detail)' stroke-width='4.5' stroke-linecap='round' stroke-linejoin='round' d='M37 34Q39 25 47 21'/><path fill='none' stroke='var(--detail)' stroke-width='3.4' stroke-linecap='round' stroke-linejoin='round' d='M42 62L54 75M58 62L46 75'/>",
    outline: "<path d='M26 41C26 23 36 11 50 11S74 23 74 41C74 49 66 50 63 45C61 52 53 53 50 46C47 53 39 52 37 45C34 50 26 49 26 41Z'/><path d='M28 55Q50 62 72 55L54.5 87Q50 94 45.5 87Z'/><path d='M42 65L53 77M58 65L47 77'/>",
  },
  koffie: {
    label: "Koffie", use: "Coffeeshop", group: "Eten en drinken",
    filled: "<path fill='currentColor' d='M18 42H70V57C70 71 60 79 44 79S18 71 18 57Z'/><path fill='none' stroke='currentColor' stroke-width='6' stroke-linecap='round' stroke-linejoin='round' d='M71 48H74Q84 48 84 56.5T74 65H69'/><path fill='var(--detail)' d='M44 70C38 65 34 61 34 57C34 51 41 50 44 55C47 50 54 51 54 57C54 61 50 65 44 70Z'/><path fill='none' stroke='currentColor' stroke-width='6' stroke-linecap='round' stroke-linejoin='round' d='M20 86.5H68'/><path fill='none' stroke='currentColor' stroke-width='5' stroke-linecap='round' stroke-linejoin='round' d='M34 34Q29 28.5 34 23T34 12M53 34Q48 28.5 53 23T53 12'/>",
    outline: "<path d='M18 42H70V57C70 71 60 79 44 79S18 71 18 57Z'/><path d='M70 47H74Q84 47 84 56.5T74 66H68'/><path d='M20 87H68'/><path d='M34 33Q29 28 34 23T34 13M53 33Q48 28 53 23T53 13'/>",
  },
  schaar: {
    label: "Schaar", use: "Kapper", group: "Verzorging",
    filled: "<path fill='currentColor' d='M35 10L50 39L65 10Q72 20 67 31L55.6 49.8L63 64L56 69L50 59L44 69L37 64L44.4 49.8L33 31Q28 20 35 10Z'/><circle fill='none' stroke='currentColor' stroke-width='7' cx='65' cy='77' r='10'/><g transform='matrix(-1 0 0 1 100 0)'><circle fill='none' stroke='currentColor' stroke-width='7' cx='65' cy='77' r='10'/></g><circle fill='var(--detail)' cx='50' cy='49' r='3.6'/>",
    outline: "<path d='M35 10L50 39L65 10Q72 20 67 31L55.6 49.8L63 64L56 69L50 59L44 69L37 64L44.4 49.8L33 31Q28 20 35 10Z'/><circle cx='66' cy='78' r='11'/><g transform='matrix(-1 0 0 1 100 0)'><circle cx='66' cy='78' r='11'/></g><circle cx='50' cy='49' r='1.5'/>",
  },
  lotus: {
    label: "Lotus", use: "Schoonheid, spa", group: "Verzorging",
    filled: "<g transform='translate(0 2)'><path fill='currentColor' d='M50 17C66 31 67 52 50 70C33 52 34 31 50 17Z'/><path fill='currentColor' d='M83 31C88 51 77 67 58 71C68 60 71 48 68 38Q75 32 83 31Z'/><path fill='currentColor' d='M93 59C87 76 71 83 53 77C69 76 80 70 86 60Q90 58 93 59Z'/><g transform='matrix(-1 0 0 1 100 0)'><path fill='currentColor' d='M83 31C88 51 77 67 58 71C68 60 71 48 68 38Q75 32 83 31Z'/><path fill='currentColor' d='M93 59C87 76 71 83 53 77C69 76 80 70 86 60Q90 58 93 59Z'/></g><path fill='none' stroke='var(--detail)' stroke-width='4.5' stroke-linecap='round' stroke-linejoin='round' d='M50 38V53'/></g>",
    outline: "<g transform='translate(0 2)'><path d='M50 17C66 31 67 52 50 70C33 52 34 31 50 17Z'/><path d='M83 31C88 51 77 67 58 71C68 60 71 48 68 38Q75 32 83 31Z'/><path d='M93 59C87 76 71 83 53 77C69 76 80 70 86 60Q90 58 93 59Z'/><g transform='matrix(-1 0 0 1 100 0)'><path d='M83 31C88 51 77 67 58 71C68 60 71 48 68 38Q75 32 83 31Z'/><path d='M93 59C87 76 71 83 53 77C69 76 80 70 86 60Q90 58 93 59Z'/></g></g>",
  },
  nagellak: {
    label: "Nagellak", use: "Nagelstudio", group: "Verzorging",
    filled: "<path fill='currentColor' d='M42 11H58Q61 11 61.3 14L64 43.5H36L38.7 14Q39 11 42 11Z'/><path fill='currentColor' d='M36 49H64C76 52 80 60 80 70V79Q80 88 71 88H29Q20 88 20 79V70C20 60 24 52 36 49Z'/><path fill='none' stroke='var(--detail)' stroke-width='5' stroke-linecap='round' stroke-linejoin='round' d='M31 76V71Q31 63 38 60'/>",
    outline: "<path d='M42 11H58Q61 11 61.3 14L64 43.5H36L38.7 14Q39 11 42 11Z'/><path d='M36 49H64C76 52 80 60 80 70V79Q80 88 71 88H29Q20 88 20 79V70C20 60 24 52 36 49Z'/>",
  },
  halter: {
    label: "Halter", use: "Sportschool", group: "Sport en beweging",
    filled: "<g transform='rotate(-32 50 50)'><rect fill='currentColor' x='33' y='45.5' width='34' height='9' rx='1'/><rect fill='currentColor' x='21' y='25' width='14' height='50' rx='5'/><rect fill='currentColor' x='9' y='35' width='9.5' height='30' rx='4'/><path fill='none' stroke='var(--detail)' stroke-width='4' stroke-linecap='round' stroke-linejoin='round' d='M28 35V49'/><g transform='matrix(-1 0 0 1 100 0)'><rect fill='currentColor' x='21' y='25' width='14' height='50' rx='5'/><rect fill='currentColor' x='9' y='35' width='9.5' height='30' rx='4'/><path fill='none' stroke='var(--detail)' stroke-width='4' stroke-linecap='round' stroke-linejoin='round' d='M28 35V49'/></g></g>",
    outline: "<g transform='rotate(-32 50 50)'><path d='M35 45.5H65M35 54.5H65'/><rect x='21' y='25' width='14' height='50' rx='5'/><rect x='9' y='35' width='12' height='30' rx='4'/><g transform='matrix(-1 0 0 1 100 0)'><rect x='21' y='25' width='14' height='50' rx='5'/><rect x='9' y='35' width='12' height='30' rx='4'/></g></g>",
  },
  pilates: {
    label: "Pilates", use: "Pilates", group: "Sport en beweging",
    filled: "<circle fill='currentColor' cx='21' cy='23' r='9.5'/><path fill='currentColor' d='M19 43C17 36 26 31 32 38L48 60L79 29C85 24 92 31 87 37L58 73C50 82 39 80 34 72Z'/><path fill='none' stroke='currentColor' stroke-width='6' stroke-linecap='round' stroke-linejoin='round' d='M36 40L61 41'/><path fill='none' stroke='currentColor' stroke-width='6' stroke-linecap='round' stroke-linejoin='round' d='M16 88H84'/><path fill='none' stroke='var(--detail)' stroke-width='4' stroke-linecap='round' stroke-linejoin='round' d='M31 47L44 66'/>",
    outline: "<circle cx='21' cy='23' r='9.5'/><path d='M19 43C17 36 26 31 32 38L48 60L79 29C85 24 92 31 87 37L58 73C50 82 39 80 34 72Z'/><path d='M36 41H63'/><path d='M16 88H84'/>",
  },
  yoga: {
    label: "Yoga", use: "Yogastudio", group: "Sport en beweging",
    filled: "<circle fill='currentColor' cx='50' cy='20' r='9.5'/><path fill='currentColor' d='M42 33H58Q66 33 65 41L61 62H39L35 41Q34 33 42 33Z'/><path fill='currentColor' d='M13 76C13 69 22 68 30 67Q50 65 70 67C78 68 87 69 87 76C87 85 74 85 64 83L50 80L36 83C26 85 13 85 13 76Z'/><path fill='none' stroke='currentColor' stroke-width='6' stroke-linecap='round' stroke-linejoin='round' d='M65 40L73 52L80 63'/><g transform='matrix(-1 0 0 1 100 0)'><path fill='none' stroke='currentColor' stroke-width='6' stroke-linecap='round' stroke-linejoin='round' d='M65 40L73 52L80 63'/></g><path fill='none' stroke='var(--detail)' stroke-width='4' stroke-linecap='round' stroke-linejoin='round' d='M37 77Q50 75 62 71'/>",
    outline: "<circle cx='50' cy='20' r='9.5'/><path d='M42 33H58Q66 33 65 41L61 62H39L35 41Q34 33 42 33Z'/><path d='M13 76C13 69 22 68 30 67Q50 65 70 67C78 68 87 69 87 76C87 85 74 85 64 83L50 80L36 83C26 85 13 85 13 76Z'/><path d='M67 41L74 52L81 64'/><g transform='matrix(-1 0 0 1 100 0)'><path d='M67 41L74 52L81 64'/></g>",
  },
  friet: {
    label: "Frietjes", use: "Frituur", group: "Eten en drinken",
    filled: "<path fill='currentColor' d='M25 26L32 24.5L34.5 50L28 47.5Z'/><path fill='currentColor' d='M36.5 15H44V53.5L38 51.5Z'/><path fill='currentColor' d='M46.5 22H53.5V54.5H46.5Z'/><path fill='currentColor' d='M56 12H63.5L62 51.5L56 53.5Z'/><path fill='currentColor' d='M68 24.5L75 26L72 47.5L65.5 50Z'/><path fill='currentColor' d='M24 50Q50 63 76 50L70 83Q69 88 64 88H36Q31 88 30 83Z'/><path fill='none' stroke='var(--detail)' stroke-width='5' stroke-linecap='round' stroke-linejoin='round' d='M39 68L40.5 78M50 70V79M61 68L59.5 78'/>",
    outline: "<path d='M29 25L38 24V52L31 49.5Z'/><path d='M45.5 14H54.5V54H45.5Z'/><path d='M62 20L71 21L69 49.5L62 52Z'/><path d='M24 50Q50 63 76 50L70 83Q69 88 64 88H36Q31 88 30 83Z'/>",
  },
  pizza: {
    label: "Pizza", use: "Pizzeria", group: "Eten en drinken",
    filled: "<path fill='currentColor' d='M15 25Q50 5 85 25Q89 28 87 32.5Q84 37 79 34Q50 19 21 34Q16 37 13 32.5Q11 28 15 25Z'/><path fill='currentColor' d='M23 40Q50 27 77 40L55 86Q50 93 45 86Z'/><circle fill='var(--detail)' cx='41' cy='46' r='5.5'/><circle fill='var(--detail)' cx='60' cy='50' r='5.5'/><circle fill='var(--detail)' cx='49' cy='67' r='5'/>",
    outline: "<path d='M15 25Q50 5 85 25Q89 28 87 32.5Q84 37 79 34Q50 19 21 34Q16 37 13 32.5Q11 28 15 25Z'/><path d='M23 40Q50 27 77 40L55 86Q50 93 45 86Z'/><circle cx='41' cy='47' r='5'/><circle cx='60' cy='50' r='5'/><circle cx='50' cy='68' r='4.5'/>",
  },
  bier: {
    label: "Bier", use: "Café", group: "Eten en drinken",
    filled: "<path fill='currentColor' d='M24 34C13 32 14 18 25 18C28 8 41 8 45 14C51 7 64 9 66 18C77 18 78 32 67 34Z'/><path fill='currentColor' d='M23 39H67V81Q67 88 60 88H30Q23 88 23 81Z'/><path fill='none' stroke='currentColor' stroke-width='6' stroke-linecap='round' stroke-linejoin='round' d='M68 48H75Q83 48 83 56V67Q83 75 75 75H68'/><path fill='none' stroke='var(--detail)' stroke-width='5' stroke-linecap='round' stroke-linejoin='round' d='M36 51V76M45 51V76M54 51V76'/>",
    outline: "<path d='M24 34C13 32 14 18 25 18C28 8 41 8 45 14C51 7 64 9 66 18C77 18 78 32 67 34Z'/><path d='M23 39H67V81Q67 88 60 88H30Q23 88 23 81Z'/><path d='M67 48H75Q83 48 83 56V67Q83 75 75 75H67'/><path d='M37 52V75M53 52V75'/>",
  },
  tulp: {
    label: "Tulp", use: "Bloemist", group: "Andere zaken",
    filled: "<path fill='currentColor' d='M29 18Q36 20 40.5 27Q44 19 50 13Q56 19 59.5 27Q64 20 71 18Q73 27 73 36C73 50 63 57 50 57S27 50 27 36Q27 27 29 18Z'/><path fill='none' stroke='currentColor' stroke-width='6' stroke-linecap='round' stroke-linejoin='round' d='M50 60V86'/><path fill='currentColor' d='M54 87C54 73 64 64 79 63C78 78 69 87 54 87Z'/><g transform='matrix(-1 0 0 1 100 0)'><path fill='currentColor' d='M54 87C54 73 64 64 79 63C78 78 69 87 54 87Z'/></g><path fill='none' stroke='var(--detail)' stroke-width='4.5' stroke-linecap='round' stroke-linejoin='round' d='M50 32V44'/>",
    outline: "<path d='M29 18Q36 20 40.5 27Q44 19 50 13Q56 19 59.5 27Q64 20 71 18Q73 27 73 36C73 50 63 57 50 57S27 50 27 36Q27 27 29 18Z'/><path d='M50 57V87'/><path d='M54 87C54 73 64 64 79 63C78 78 69 87 54 87Z'/><g transform='matrix(-1 0 0 1 100 0)'><path d='M54 87C54 73 64 64 79 63C78 78 69 87 54 87Z'/></g>",
  },
  poot: {
    label: "Hondenpoot", use: "Dierenzaak", group: "Andere zaken",
    filled: "<path fill='currentColor' d='M50 47C62 47 75 62 75 73C75 83 66 86 59 83Q50 79 41 83C34 86 25 83 25 73C25 62 38 47 50 47Z'/><ellipse fill='currentColor' cx='78' cy='46' rx='8' ry='10.5' transform='rotate(25 78 46)'/><ellipse fill='currentColor' cx='61' cy='26' rx='8.5' ry='12' transform='rotate(8 61 26)'/><g transform='matrix(-1 0 0 1 100 0)'><ellipse fill='currentColor' cx='78' cy='46' rx='8' ry='10.5' transform='rotate(25 78 46)'/><ellipse fill='currentColor' cx='61' cy='26' rx='8.5' ry='12' transform='rotate(8 61 26)'/></g><path fill='none' stroke='var(--detail)' stroke-width='4.5' stroke-linecap='round' stroke-linejoin='round' d='M36 70Q39 61 47 57'/>",
    outline: "<path d='M50 47C62 47 75 62 75 73C75 83 66 86 59 83Q50 79 41 83C34 86 25 83 25 73C25 62 38 47 50 47Z'/><ellipse cx='78' cy='46' rx='8' ry='10.5' transform='rotate(25 78 46)'/><ellipse cx='61' cy='26' rx='8.5' ry='12' transform='rotate(8 61 26)'/><g transform='matrix(-1 0 0 1 100 0)'><ellipse cx='78' cy='46' rx='8' ry='10.5' transform='rotate(25 78 46)'/><ellipse cx='61' cy='26' rx='8.5' ry='12' transform='rotate(8 61 26)'/></g>",
  },
};
