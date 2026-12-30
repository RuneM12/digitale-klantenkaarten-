// Stempel-iconen voor de Wallet-kaart, getekend op 100 x 100.
// Dit is de bron. De Wallet-kaart gebruikt een omgezette versie:
// na een wijziging `node scripts/stempel-iconen.mjs` draaien (maakt supabase/functions/_shared/stamp-icons.ts).
// Een nieuw icoon moet ook in de lijst van admin_set_branding (database) staan.
//
// filled: hoofdkleur = currentColor, detailkleur = var(--detail). outline: enkel lijnen (kleur en dikte van buitenaf).

export type StampIcon = { label: string; filled: string; outline: string };

export const STAMP_ICONS: Record<string, StampIcon> = {
  burger: {
    label: "Burger",
    filled: "<path fill='currentColor' d='M16 45C16 27 31 18 50 18S84 27 84 45Q84 48 81 48H19Q16 48 16 45Z'/><g fill='var(--detail)'><ellipse cx='37' cy='32' rx='3.6' ry='2.3' transform='rotate(-25 37 32)'/><ellipse cx='51' cy='27' rx='3.6' ry='2.3'/><ellipse cx='64' cy='33' rx='3.6' ry='2.3' transform='rotate(25 64 33)'/><ellipse cx='49' cy='38' rx='3.6' ry='2.3'/></g><path fill='none' stroke='var(--detail)' stroke-width='5.5' stroke-linecap='round' stroke-linejoin='round' d='M16 55Q22.5 50 28 55T39.5 55T51 55T62.5 55T74 55T84 55'/><rect x='15' y='60.5' width='70' height='9.5' rx='4.7' fill='currentColor'/><path fill='currentColor' d='M18 73.5H82Q83 84 72 84H28Q17 84 18 73.5Z'/>",
    outline: "<path d='M16 45C16 27 31 18 50 18S84 27 84 45Q84 48 81 48H19Q16 48 16 45Z'/><rect x='15' y='55' width='70' height='11' rx='5.5'/><path d='M18 73H82Q83 84 72 84H28Q17 84 18 73Z'/>",
  },
  steak: {
    label: "Steak",
    filled: "<path fill='currentColor' d='M17 45C16 27 33 15 53 17C75 19 90 32 87 49C85 62 73 63 66 72C58 83 42 88 30 80C19 72 18 58 17 45Z'/><path fill='none' stroke='var(--detail)' stroke-width='4' d='M25 46C24 32 37 23 53 25C70 27 81 36 79 48C77 57 67 58 60 67C53 76 42 79 34 73C26 67 26 56 25 46Z'/><path fill='none' stroke='var(--detail)' stroke-width='7' stroke-linecap='round' stroke-linejoin='round' d='M37 37Q48 42 61 36M48 40Q49 52 42 63'/>",
    outline: "<path d='M17 45C16 27 33 15 53 17C75 19 90 32 87 49C85 62 73 63 66 72C58 83 42 88 30 80C19 72 18 58 17 45Z'/><path d='M37 38Q48 43 61 37M48 41Q49 52 42 63'/>",
  },
  brood: {
    label: "Brood",
    filled: "<g transform='rotate(-32 50 50)'><path fill='currentColor' d='M9 52C9 34 27 28 50 28S91 34 91 52C91 67 75 72 50 72S9 67 9 52Z'/><g fill='none' stroke='var(--detail)' stroke-width='5' stroke-linecap='round'><path d='M27 58Q27 45 36 38'/><path d='M45 60Q45 46 54 37'/><path d='M63 59Q63 46 72 40'/></g></g>",
    outline: "<g transform='rotate(-32 50 50)'><path d='M9 52C9 34 27 28 50 28S91 34 91 52C91 67 75 72 50 72S9 67 9 52Z'/><path d='M27 58Q27 45 36 38M45 60Q45 46 54 37M63 59Q63 46 72 40'/></g>",
  },
  croissant: {
    label: "Croissant",
    filled: "<g transform='translate(0 3)'><g fill='currentColor' stroke='currentColor' stroke-width='1.5' stroke-linejoin='round'><path d='M43.5 51.1 L36.3 30.3 Q50.0 19.0 63.7 30.3 L56.5 51.1 Q50.0 49.0 43.5 51.1Z'/><path d='M58.5 50.8 L66.7 32.5 Q81.5 32.5 81.5 48.8 L69.9 56.6 Q65.1 52.0 58.5 50.8Z'/><path d='M30.1 56.6 L18.5 48.8 Q18.5 32.5 33.3 32.5 L41.5 50.8 Q34.9 52.0 30.1 56.6Z'/><path d='M71.9 57.9 L82.4 52.1 Q91.6 64.5 86.9 79.2 L85.9 79.0 Q81.7 65.8 71.9 57.9Z'/><path d='M14.1 79.0 L13.1 79.2 Q8.4 64.5 17.6 52.1 L28.1 57.9 Q18.3 65.8 14.1 79.0Z'/></g><g fill='none' stroke='var(--detail)' stroke-width='3.6' stroke-linecap='round'><path d='M43 34Q50 31 57 34'/><path d='M25 45Q28 40 33 38'/><path d='M75 45Q72 40 67 38'/></g></g>",
    outline: "<g transform='translate(0 3)'><path d='M43.5 51.1 L36.3 30.3 Q50.0 19.0 63.7 30.3 L56.5 51.1 Q50.0 49.0 43.5 51.1Z'/><path d='M58.5 50.8 L66.7 32.5 Q81.5 32.5 81.5 48.8 L69.9 56.6 Q65.1 52.0 58.5 50.8Z'/><path d='M30.1 56.6 L18.5 48.8 Q18.5 32.5 33.3 32.5 L41.5 50.8 Q34.9 52.0 30.1 56.6Z'/><path d='M71.9 57.9 L82.4 52.1 Q91.6 64.5 86.9 79.2 L85.9 79.0 Q81.7 65.8 71.9 57.9Z'/><path d='M14.1 79.0 L13.1 79.2 Q8.4 64.5 17.6 52.1 L28.1 57.9 Q18.3 65.8 14.1 79.0Z'/></g>",
  },
};
