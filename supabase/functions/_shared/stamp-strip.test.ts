// Draaien: deno test -A supabase/functions/_shared/stamp-strip.test.ts
import { STAMP_SHAPES } from "./stamp-icons.ts";
import { STAMP_ICONS } from "../../../apps/web/src/lib/stampIcons.ts";

Deno.test("elk icoon uit het beheer bestaat ook voor de Wallet-kaart", () => {
  const [web, wallet] = [Object.keys(STAMP_ICONS).sort(), Object.keys(STAMP_SHAPES).sort()];
  if (web.join() !== wallet.join()) throw new Error(`verschil: ${web} / ${wallet}`);
});
