// Opmaak van de welkomstmail: tekst per zaak + huisstijl van de zaak -> onderwerp, HTML en platte tekst.

export type WelcomeMail = {
  email: string;
  first_name: string;
  merchant_name: string;
  branding: { logo_url?: string; primary_color?: string; background_color?: string };
  subject: string;
  body: string;
  reply_to: string | null;
};

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const color = (value: string | undefined, fallback: string) =>
  /^#[0-9a-f]{6}$/i.test(value ?? "") ? value! : fallback;

/** Iedereen kan bij het registreren een naam en andermans e-mailadres intikken: nooit een link als naam doorsturen. */
function safeName(name: string): string {
  const clean = name.replace(/\s+/g, " ").trim();
  return /[:/\\@<>]|www\.|\.\p{L}{2,}/iu.test(clean) ? "klant" : clean;
}

export function renderWelcomeMail(m: WelcomeMail): { subject: string; html: string; text: string } {
  const values: Record<string, string> = { voornaam: safeName(m.first_name), zaak: m.merchant_name };
  const fill = (s: string) => s.replace(/\{\{(\w+)\}\}/g, (all, key) => values[key] ?? all);
  // Eerst de opmaak van de tekst zelf, dan pas de namen: zo kan een naam nooit opmaak worden.
  const inline = (s: string) =>
    escapeHtml(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/\{\{(\w+)\}\}/g, (all, key) => key in values ? escapeHtml(values[key]) : all);

  const primary = color(m.branding.primary_color, "#1f2937");
  const background = color(m.branding.background_color, "#f4f4f5");
  const name = escapeHtml(m.merchant_name);
  const why = `Je krijgt deze mail omdat je een digitale klantenkaart aanmaakte bij ${m.merchant_name}.`;

  const blocks = m.body.trim().split(/\n\s*\n/).map((block) => {
    const lines = block.split("\n");
    const items = lines.filter((l) => l.startsWith("- "));
    const rest = lines.filter((l) => !l.startsWith("- "));
    return (rest.length ? `<p style="margin:0 0 ${items.length ? 8 : 18}px">${rest.map(inline).join("<br>")}</p>` : "") +
      (items.length
        ? `<ul style="margin:0 0 18px;padding-left:22px">${items.map((l) => `<li style="margin-bottom:6px">${inline(l.slice(2))}</li>`).join("")}</ul>`
        : "");
  }).join("\n");

  const logo = /^https:\/\//.test(m.branding.logo_url ?? "")
    ? `<img src="${escapeHtml(m.branding.logo_url!)}" alt="${name}" height="96" style="display:block;margin:0 auto;height:96px;width:auto;max-width:240px;border:0;font-size:24px;font-weight:bold;color:${primary}">`
    : `<span style="font-size:24px;font-weight:bold;color:${primary}">${name}</span>`;

  const html = `<!DOCTYPE html>
<html lang="nl-BE">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(fill(m.subject))}</title></head>
<body style="margin:0;padding:0;background:${background}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${background}"><tr><td align="center" style="padding:28px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#26201d">
<tr><td align="center" style="padding:0 0 20px">${logo}</td></tr>
<tr><td style="background:#ffffff;border-top:4px solid ${primary};padding:28px 28px 12px">
${blocks}
</td></tr>
<tr><td align="center" style="padding:18px 12px 0;font-size:12px;color:#6b625d">${escapeHtml(why)}</td></tr>
</table>
</td></tr></table>
</body>
</html>`;

  return {
    subject: fill(m.subject),
    html,
    text: `${fill(m.body.replace(/\*\*(.+?)\*\*/g, "$1")).trim()}\n\n--\n${why}\n`,
  };
}
