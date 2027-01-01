// De QR-code en de emoji-stempels op de klantenkaart. Dezelfde regels als in
// supabase/functions/_shared/card.ts (getest in card.test.ts). Zie docs/decisions/0028.

export const POWERED_BY = "Powered by Loyaal";

/** Link in de QR-code: enkel het willekeurige klantnummer uit de database, geen naam of e-mailadres. */
export const cardQr = (customerId: string, origin: string) => `${origin}/k/${customerId}`;

export type Scan = { kind: "customer"; id: string } | { kind: "sign" } | { kind: "other" };

/** Wat staat er in een gescande QR-code: een klantenkaart, het bordje van een zaak, of iets anders? */
export function readScan(text: string): Scan {
  let path = "";
  try { path = new URL(text).pathname; } catch { return { kind: "other" }; }
  const id = path.match(/^\/k\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/?$/i)?.[1];
  if (id) return { kind: "customer", id: id.toLowerCase() };
  return path.startsWith("/s/") ? { kind: "sign" } : { kind: "other" };
}

const MAX_IN_ROW = 12;
/** Bv. "🍔🍔🍔○○○". Te veel voor één rij? Dan als tekst. */
export function stampRow(emoji: string | undefined, balance: number, goal: number): string {
  const e = emoji || "●";
  const have = Math.min(Math.max(balance, 0), goal);
  if (goal > MAX_IN_ROW) return `${e} ${have} van ${goal}`;
  return e.repeat(have) + "○".repeat(goal - have);
}

/** Voorstel per getekend stempel-icoon (stampIcons.ts). De beheerder mag elke andere emoji kiezen. */
export const ICON_EMOJI: Record<string, string> = {
  burger: "🍔", steak: "🥩", brood: "🍞", croissant: "🥐", ijsje: "🍦", koffie: "☕", friet: "🍟", pizza: "🍕", bier: "🍺",
  cupcake: "🧁", donut: "🍩", bubbletea: "🧋", sushi: "🍣", noedels: "🍜", vis: "🐟", kaas: "🧀", wijn: "🍷", cocktail: "🍸",
  schaar: "💇", lotus: "🪷", nagellak: "💅", lippenstift: "💄", snor: "💈", stenen: "💆", halter: "💪", pilates: "🤸", yoga: "🧘",
  padel: "🎾", fiets: "🚲", auto: "🚗", tulp: "🌷", poot: "🐾", tshirt: "👕", ring: "💍", bril: "👓", boek: "📖",
};

/** De laatst getypte emoji uit een invoerveld, of undefined als er geen in staat. */
export function lastEmoji(text: string): string | undefined {
  const parts = [...new Intl.Segmenter("nl", { granularity: "grapheme" }).segment(text)].map((s) => s.segment);
  return parts.filter((p) => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(p) && !/[ -~]/.test(p) && [...p].length <= 10).at(-1);
}
