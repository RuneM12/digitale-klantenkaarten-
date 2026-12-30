// Zet de stempel-iconen (apps/web/src/lib/stampIcons.ts) om naar punten die de edge function kan tekenen.
// Gebruik: node scripts/stempel-iconen.mjs   (Node 22.18+ en playwright met Chromium nodig)
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { STAMP_ICONS } from "../apps/web/src/lib/stampIcons.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch();
const page = await browser.newPage();

/** Elke vorm in de tekening als [kleur, gevuld, lijndikte, punten]. */
function shapes(outline) {
  const TOLERANCE = 0.08;
  const simplify = (pts) => {
    if (pts.length < 3) return pts;
    const [a, b] = [pts[0], pts.at(-1)], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let far = 0, at = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i];
      const d = len < 1e-6 ? Math.hypot(p[0] - a[0], p[1] - a[1])
        : Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / len;
      if (d > far) { far = d; at = i; }
    }
    return far <= TOLERANCE ? [a, b] : [...simplify(pts.slice(0, at + 1)).slice(0, -1), ...simplify(pts.slice(at))];
  };
  const svg = document.querySelector("svg"), out = [];
  // Een pad met meerdere lijnen (M ... M ...) eerst splitsen.
  for (const el of svg.querySelectorAll("path")) {
    const parts = el.getAttribute("d").split(/(?=M)/).filter(Boolean);
    if (parts.length < 2) continue;
    for (const d of parts) { const c = el.cloneNode(); c.setAttribute("d", d); el.before(c); }
    el.remove();
  }
  for (const el of svg.querySelectorAll("path,ellipse,circle,rect")) {
    const css = getComputedStyle(el), m = svg.getCTM().inverse().multiply(el.getCTM());
    const filled = css.fill !== "none", stroked = css.stroke !== "none";
    const n = Math.ceil(el.getTotalLength() * 5), pts = [];
    for (let i = 0; i <= n; i++) {
      const p = el.getPointAtLength(el.getTotalLength() * i / n).matrixTransform(m);
      pts.push([p.x, p.y]);
    }
    const detail = !outline && (filled ? css.fill : css.stroke) === "rgb(0, 255, 0)";
    out.push([detail ? 1 : 0, filled ? 1 : 0, stroked ? parseFloat(css.strokeWidth) : 0,
      simplify(pts).flat().map((v) => Math.round(v * 10) / 10)]);
  }
  return out;
}

let out = `// Automatisch gemaakt door scripts/stempel-iconen.mjs. Niet met de hand aanpassen.
// Vormen op 100 x 100: [0 = hoofdkleur / 1 = detail, 1 = gevuld, lijndikte, [x, y, x, y, ...]]
export type IconShape = [number, number, number, number[]];
export const STAMP_SHAPES: Record<string, { filled: IconShape[]; outline: IconShape[] }> = {\n`;
for (const [key, icon] of Object.entries(STAMP_ICONS)) {
  const draw = async (inner, attrs, outline) => {
    await page.setContent(`<svg width="100" height="100" viewBox="0 0 100 100" ${attrs}>${inner}</svg>`);
    return JSON.stringify(await page.evaluate(shapes, outline));
  };
  out += `  ${key}: {\n    filled: ${await draw(icon.filled, 'style="color:#f00;--detail:#0f0"', false)},\n`
    + `    outline: ${await draw(icon.outline, 'fill="none" stroke="#fff" stroke-width="3.4"', true)},\n  },\n`;
}
await browser.close();
writeFileSync(new URL("../supabase/functions/_shared/stamp-icons.ts", import.meta.url), out + "};\n");
