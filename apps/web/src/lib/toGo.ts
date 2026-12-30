/**
 * Hoeveel stempels nog, en waarvoor: "Nog 3 stempels voor een gratis zuurdesembrood".
 * Dezelfde regel als toGoText in supabase/functions/_shared/rewards.ts (kaart en meldingen).
 */
export function toGoText(count: number, title: string): string {
  const free = title.match(/^(1 |een )?gratis (.+?)(?: naar keuze)?$/i);
  const goal = free ? `voor ${free[1] ? "een" : "uw"} gratis ${free[2]}` : `tot ${title.replace(/^Uw /, "uw ")}`;
  return `Nog ${count} ${count === 1 ? "stempel" : "stempels"} ${goal}`;
}
