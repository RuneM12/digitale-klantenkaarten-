// deno test --allow-env supabase/functions/_shared/welcome-push.test.ts
import { ISSUER_ID } from "./google-wallet.ts";
import { offerText } from "./offer.ts";
import { savedCustomer } from "./welcome-push.ts";

const ID = "15000000-0000-0000-0000-0000000000c1";
const callback = (event: Record<string, unknown>) => ({ signature: "x", signedMessage: JSON.stringify(event) });

function check(ok: boolean, what: string) {
  if (!ok) throw new Error(what);
}

Deno.test("enkel een bewaarde klantenkaart van ons telt", () => {
  const objectId = `${ISSUER_ID}.klant-${ID}`;
  check(savedCustomer(callback({ eventType: "save", objectId })) === ID, "bewaren");
  check(savedCustomer(callback({ eventType: "del", objectId })) === null, "verwijderen");
  check(savedCustomer(callback({ eventType: "save", objectId: `123.klant-${ID}` })) === null, "andere uitgever");
  check(savedCustomer(callback({ eventType: "save", objectId: `${ISSUER_ID}.klant-x' or 1=1` })) === null, "geen klant-id");
  for (const bad of [null, {}, { signedMessage: "geen json" }, { signedMessage: "null" }]) {
    check(savedCustomer(bad) === null, JSON.stringify(bad));
  }
});

Deno.test("tekst van Lucky Meat op de iPhone", () => {
  const text = offerText("Welkom!", "Doe een aankoop en krijg een gratis entrecôte burger.");
  check(text === "Welkom! Doe een aankoop en krijg een gratis entrecôte burger.", text);
});
