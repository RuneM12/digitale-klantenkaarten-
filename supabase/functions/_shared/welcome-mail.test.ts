// deno test supabase/functions/_shared/welcome-mail.test.ts
import { renderWelcomeMail, type WelcomeMail } from "./welcome-mail.ts";

function check(ok: boolean, what: string) {
  if (!ok) throw new Error(what);
}

const mail = (over: Partial<WelcomeMail> = {}): WelcomeMail => ({
  email: "sofie@test.be", first_name: "Sofie", merchant_name: "Vlees & Co", branding: {},
  subject: "Welkom bij {{zaak}}, {{voornaam}}!",
  body: "Hallo {{voornaam}},\n\n**Voordelen**\n- Eerste\n- Tweede\n\nTot snel bij {{zaak}}!",
  reply_to: null, ...over,
});

Deno.test("naam, zaak en opmaak komen in de mail", () => {
  const r = renderWelcomeMail(mail());
  check(r.subject === "Welkom bij Vlees & Co, Sofie!", r.subject);
  check(r.html.includes("Hallo Sofie,") && r.html.includes("Vlees &amp; Co"), "naam of zaak ontbreekt");
  check(r.html.includes("<strong>Voordelen</strong>") && r.html.split("<li").length === 3, "opmaak ontbreekt");
  check(r.text.startsWith("Hallo Sofie,\n\nVoordelen\n- Eerste"), r.text);
  check(!(r.html + r.text + r.subject).includes("{{"), "invulveld niet ingevuld");
});

Deno.test("huisstijl van de zaak, met veilige terugval", () => {
  const r = renderWelcomeMail(mail({ branding: { primary_color: "#893a23", logo_url: "https://x.test/logo.png" } }));
  check(r.html.includes("#893a23") && r.html.includes('src="https://x.test/logo.png"'), "huisstijl ontbreekt");
  const kaal = renderWelcomeMail(mail({ branding: { primary_color: 'red"><script>' } })).html;
  check(!kaal.includes("<script>") && !kaal.includes("<img"), "ongeldige kleur of leeg logo");
});

Deno.test("een naam kan geen link, HTML of opmaak worden", () => {
  for (const first_name of ["Win op https://slecht.test", "kijk slecht.com", "<b>x</b>"]) {
    check(renderWelcomeMail(mail({ first_name })).subject.endsWith(", klant!"), first_name);
  }
  check(renderWelcomeMail(mail({ first_name: "**Jan**" })).html.includes("Hallo **Jan**,"), "naam werd opmaak");
  for (const first_name of ["Jean-Pierre", "J.P.", "Zoë", "D'hondt"]) {
    check(renderWelcomeMail(mail({ first_name })).subject.includes(first_name), first_name);
  }
});
