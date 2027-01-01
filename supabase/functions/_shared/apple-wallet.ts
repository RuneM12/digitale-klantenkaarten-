// Apple Wallet: certificaat, kaart (.pkpass) opbouwen en ondertekenen, updates via APNs.
//
// Het sleutelpaar wordt hier zelf aangemaakt en blijft in de database (tabel
// apple_wallet_config, enkel service role). De beheerder downloadt enkel de
// certificaataanvraag, laat die ondertekenen door Apple en laadt het certificaat
// terug op. Zo hoeft niemand een sleutel over te typen of door te sturen.
//
// Documentatie: https://developer.apple.com/documentation/walletpasses
import forge from "npm:node-forge@1.3.1";
import { zipSync } from "npm:fflate@0.8.2";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { APP_URL, type Customer, type Merchant } from "./google-wallet.ts";
import { belgianDate, quoteOfTheDay } from "./quotes.ts";
import { bodyOf, fullDate, shortDate } from "./offer.ts";
import { cardQr, hasPhoto, POWERED_BY, stampRow } from "./card.ts";
import { type IconShape, STAMP_SHAPES } from "./stamp-icons.ts";
import { howToSave, nextTier, readyText, toGoText } from "./rewards.ts";

export type AppleConfig = {
  team_id: string | null;
  pass_type_id: string | null;
  private_key_pem: string | null;
  csr_pem: string | null;
  cert_pem: string | null;
  cert_expires_at: string | null;
  apns_key_id: string | null;
  apns_key_p8: string | null;
};

export type ApplePass = {
  customer_id: string;
  auth_token: string;
  last_message: string | null;
  offer_title?: string | null;
  offer_text?: string | null;
  offer_until?: string | null;
  synced_at: string | null;
};

const WWDR_URL = "https://www.apple.com/certificateauthority/AppleWWDRCAG4.cer";
const UID_OID = "0.9.2342.19200300.100.1.1";

export const webServiceUrl = () => `${Deno.env.get("SUPABASE_URL")}/functions/v1/apple-wallet/`;

export async function loadConfig(admin: SupabaseClient): Promise<AppleConfig> {
  const { data } = await admin.from("apple_wallet_config").select("*").eq("id", 1).maybeSingle();
  return (data ?? {
    team_id: null, pass_type_id: null, private_key_pem: null, csr_pem: null, cert_pem: null,
    cert_expires_at: null, apns_key_id: null, apns_key_p8: null,
  }) as AppleConfig;
}

export function isReady(c: AppleConfig): boolean {
  return Boolean(c.team_id && c.pass_type_id && c.private_key_pem && c.cert_pem);
}

/** Wat de beheerder mag zien: nooit de sleutels zelf. */
export function publicStatus(c: AppleConfig) {
  return {
    team_id: c.team_id,
    pass_type_id: c.pass_type_id,
    has_csr: Boolean(c.csr_pem),
    has_cert: Boolean(c.cert_pem),
    cert_expires_at: c.cert_expires_at,
    apns_key_id: c.apns_key_id,
    has_apns_key: Boolean(c.apns_key_p8),
    ready: isReady(c),
  };
}

// ---------------------------------------------------------------------------
// Certificaat
// ---------------------------------------------------------------------------

/** Nieuw sleutelpaar + certificaataanvraag (CSR). Het oude certificaat vervalt dan. */
export async function makeCsr(): Promise<{ privateKeyPem: string; csrPem: string }> {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const privateKey = forge.pki.privateKeyFromAsn1(forge.asn1.fromDer(bytesToBinary(pkcs8))) as forge.pki.rsa.PrivateKey;
  const publicKey = forge.pki.setRsaPublicKey(privateKey.n, privateKey.e);

  const csr = forge.pki.createCertificationRequest();
  csr.publicKey = publicKey;
  csr.setSubject([
    { name: "commonName", value: "Klantenkaart" },
    { name: "countryName", value: "BE" },
  ]);
  csr.sign(privateKey, forge.md.sha256.create());
  return { privateKeyPem: forge.pki.privateKeyToPem(privateKey), csrPem: forge.pki.certificationRequestToPem(csr) };
}

/** Controleert het certificaat van Apple (.cer) tegen onze sleutel en de Pass Type ID. */
export function checkCert(cerBase64: string, cfg: AppleConfig): { certPem: string; expiresAt: string; passTypeId: string } {
  if (!cfg.private_key_pem) throw new UserError("Maak eerst een certificaataanvraag.");
  let cert: forge.pki.Certificate;
  try {
    const binary = atob(cerBase64.replace(/\s+/g, ""));
    cert = binary.startsWith("-----BEGIN")
      ? forge.pki.certificateFromPem(binary)
      : forge.pki.certificateFromAsn1(forge.asn1.fromDer(binary));
  } catch {
    throw new UserError("Dit is geen geldig certificaatbestand (.cer).");
  }
  const key = forge.pki.privateKeyFromPem(cfg.private_key_pem) as forge.pki.rsa.PrivateKey;
  const pub = cert.publicKey as forge.pki.rsa.PublicKey;
  if (!pub.n || pub.n.compareTo(key.n) !== 0) {
    throw new UserError("Dit certificaat hoort niet bij de laatste aanvraag. Download de aanvraag opnieuw en maak een nieuw certificaat.");
  }
  const uid = cert.subject.getField({ type: UID_OID })?.value as string | undefined;
  if (!uid || !uid.startsWith("pass.")) throw new UserError("Dit is geen Pass Type ID-certificaat.");
  if (cfg.pass_type_id && uid !== cfg.pass_type_id) {
    throw new UserError(`Dit certificaat is voor ${uid}, niet voor ${cfg.pass_type_id}.`);
  }
  if (cert.validity.notAfter.getTime() < Date.now()) throw new UserError("Dit certificaat is verlopen.");
  return { certPem: forge.pki.certificateToPem(cert), expiresAt: cert.validity.notAfter.toISOString(), passTypeId: uid };
}

/** Controleert de APNs-sleutel (.p8) door ze in te laden. */
export async function checkApnsKey(p8: string): Promise<string> {
  const pem = p8.trim();
  if (!/^-----BEGIN PRIVATE KEY-----[\s\S]+-----END PRIVATE KEY-----$/.test(pem)) {
    throw new UserError("Dit is geen geldige APNs-sleutel (.p8).");
  }
  try {
    await importEcKey(pem);
  } catch {
    throw new UserError("Deze APNs-sleutel kan niet gelezen worden.");
  }
  return pem;
}

export class UserError extends Error {}

// ---------------------------------------------------------------------------
// De kaart
// ---------------------------------------------------------------------------

function rgb(hex: string | undefined, fallback: string): string {
  const h = /^#[0-9a-f]{6}$/i.test(hex ?? "") ? hex! : fallback;
  const n = parseInt(h.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

/** Witte of donkere tekst, afhankelijk van hoe licht de achtergrond is. */
function textOn(hex: string | undefined): string {
  const h = /^#[0-9a-f]{6}$/i.test(hex ?? "") ? hex! : "#1B2F5E";
  const n = parseInt(h.slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? "rgb(31, 41, 55)" : "rgb(255, 255, 255)";
}

/** Loopt er een aanbieding op deze kaart? */
function currentOffer(p: ApplePass) {
  return p.offer_title && p.offer_text && p.offer_until && p.offer_until >= belgianDate()
    ? { title: p.offer_title, text: p.offer_text, body: bodyOf(p.offer_text, p.offer_title), until: p.offer_until, label: `NIEUWS T/M ${shortDate(p.offer_until).toUpperCase()}` }
    : null;
}

/** Zin onder de stempels, enkel voor zaken met één beloning. Bij meer beloningen zeggen de velden en sterretjes het. */
export function stripSentence(m: Merchant, c: Customer): string | null {
  if ((m.tiers?.length ?? 0) !== 1) return null;
  const next = nextTier(m, c.stamp_balance);
  return toGoText(Math.max(0, next.threshold - c.stamp_balance), next.title);
}

/**
 * offerOnStrip: de aanbieding staat al volledig op de afbeelding (zie offerStrips).
 * photo: de kaart met foto, met de stempels als emoji in een tekstveld eronder (zie card.ts).
 * sentenceOnStrip: "Nog 3 stempels voor…" staat al onder de stempels, dus niet nog eens in de velden.
 */
export function passJson(cfg: AppleConfig, m: Merchant, c: Customer, p: ApplePass, offerOnStrip = false, sentenceOnStrip = false, photo = false) {
  const next = nextTier(m, c.stamp_balance);
  const toGo = Math.max(0, next.threshold - c.stamp_balance);
  const bg = m.branding.primary_color ?? "#1B2F5E";
  const accent = m.branding.highlight_color ?? m.branding.accent_color;
  // Loopt er een aanbieding, dan staat ze op de voorkant en met de volledige tekst bovenaan de
  // achterkant. Enkel "bericht" geeft een melding: bij twee gewijzigde velden met een melding
  // kiest de iPhone zelf wat hij toont.
  const offer = currentOffer(p);
  const message = {
    key: "bericht",
    label: "Laatste bericht",
    value: p.last_message || (p.last_message === "" ? `Bedankt voor uw bezoek aan ${m.name}!` : `Welkom bij ${m.name}!`),
    // Leeg (niet null) = het vorige bericht ging over een beloning die al gegeven is. Die wissel is stil (zie 0029).
    ...(p.last_message === "" ? {} : { changeMessage: "%@" }),
  };
  const back: Record<string, unknown>[] = [];
  // Kwam er na de aanbieding nog een persoonlijk bericht (bv. "Bijna aan uw beloning")? Dan beide tonen.
  if (offer && offer.text !== p.last_message) back.push({ key: "aanbieding", label: offer.label, value: offer.text });
  if (offer) back.push(message);
  if (m.branding.website_url) {
    back.push({ key: "website", label: "WEBSITE", value: m.branding.website_url,
      attributedValue: `<a href="${m.branding.website_url}">Bezoek onze website</a>` });
  }
  if (m.branding.review_url) {
    back.push({ key: "reviews", label: "REVIEW", value: m.branding.review_url,
      attributedValue: `<a href="${m.branding.review_url}">Laat een review achter</a>` });
  }
  // Bewust zonder changeMessage: de kaart verandert elke dag, maar stil.
  if (m.branding.daily_quote) back.push({ key: "quote", label: "QUOTE VAN DE DAG", value: quoteOfTheDay() });
  if (!offer) back.push(message);
  back.push({ key: "spaar", label: "Zo spaart u", value: howToSave(m) });
  if (c.welcome_gift) back.push({ key: "welkom", label: "Welkomstcadeau", value: `${c.welcome_gift} bij uw eerste aankoop.` });
  back.push({
    key: "online",
    label: "Uw kaart online",
    value: `${APP_URL}/s/${m.slug}`,
    attributedValue: `<a href="${APP_URL}/s/${m.slug}">Open uw klantenkaart</a>`,
  });
  if (m.branding.tagline) back.push({ key: "zaak", label: m.name, value: m.branding.tagline });

  const ready = readyText(c);
  // Op de kaart met foto is het opschrift kort: de naam van de klant en de volledige beloning staan achteraan.
  if (photo) {
    back.push({ key: "klant", label: "Klantenkaart van", value: c.first_name });
    if (ready) back.unshift({ key: "klaar", label: "KLAAR VOOR U", value: ready });
  }
  const readyCount = c.reward_credits + (c.welcome_gift ? 1 : 0);
  return {
    formatVersion: 1,
    passTypeIdentifier: cfg.pass_type_id,
    teamIdentifier: cfg.team_id,
    serialNumber: c.id,
    authenticationToken: p.auth_token,
    webServiceURL: webServiceUrl(),
    organizationName: m.name,
    description: `Klantenkaart ${m.name}`,
    // Naam van de zaak altijd naast het (kleine) logo.
    logoText: m.name,
    backgroundColor: rgb(bg, "#1B2F5E"),
    foregroundColor: textOn(bg),
    labelColor: accent && /^#[0-9a-f]{6}$/i.test(accent) && contrast(accent, bg) > 2.5 ? rgb(accent, "#B8894F") : textOn(bg),
    sharingProhibited: true,
    barcodes: [{ format: "PKBarcodeFormatQR", message: cardQr(c.id), messageEncoding: "iso-8859-1", altText: POWERED_BY }],
    ...featuredActions(m, Boolean(offer)),
    storeCard: {
      // Kop: zichtbaar als de kaart tussen andere kaarten in Wallet zit.
      headerFields: [{ key: "stempels", label: "STEMPELS", value: `${c.stamp_balance}/${m.stamp_goal}` }],
      // Geen tekst over de stempelrij (strip-afbeelding).
      primaryFields: [],
      ...(photo ? {
        secondaryFields: [{
          key: "rij",
          label: (ready ? `Klaar voor u: ${ready}` : toGoText(toGo, next.title)).toUpperCase(),
          value: stampRow(m, c.stamp_balance),
        }],
        auxiliaryFields: [],
      } : {
        secondaryFields: [
          { key: "naam", label: "KLANT", value: c.first_name },
          ...(sentenceOnStrip && !ready ? [] : [ready
            ? { key: "status", label: "KLAAR OM IN TE WISSELEN", value: readyCount === 1 ? "1 beloning" : `${readyCount} beloningen`, textAlignment: "PKTextAlignmentRight" }
            : { key: "status", label: "NOG TE SPAREN", value: `${toGo} ${toGo === 1 ? "stempel" : "stempels"}`, textAlignment: "PKTextAlignmentRight" }]),
        ],
        // Lukte de afbeelding met de aanbieding niet, dan komt de titel hier in de plaats van de beloning.
        // Zonder changeMessage: de melding over een beloning komt van "bericht" (zie wallet-sync).
        auxiliaryFields: [offer && !offerOnStrip
          ? { key: "nieuws", label: offer.label, value: offer.title }
          : ready
            ? { key: "beloning", label: c.reward_credits > 0 ? "KLAAR VOOR U" : "BIJ UW EERSTE AANKOOP", value: ready }
            : { key: "beloning", label: (m.tiers?.length ?? 0) > 1 ? "VOLGENDE BELONING" : "BELONING", value: next.title }],
      }),
      backFields: back,
    },
  };
}

/**
 * Tikbare tegels onder de open kaart, hoogstens twee (iOS 27 en later; oudere iPhones negeren dit en tonen enkel de
 * link op de achterkant). Apple kiest titel en icoon per type en heeft geen type "website" of
 * "review": "shop" past het best bij de website van een zaak, de reviewlink blijft op de achterkant.
 * Loopt er een aanbieding, dan staat eerst een tegel naar de klantenpagina, met de aanbieding bovenaan.
 */
function featuredActions(m: Merchant, offer: boolean) {
  const actions = [
    ...(offer ? [{ identifier: "aanbieding", type: "viewOffersRewards", url: `${APP_URL}/s/${m.slug}` }] : []),
    ...(m.branding.website_url ? [{ identifier: "website", type: "shop", url: m.branding.website_url }] : []),
  ];
  return actions.length ? { featuredActions: actions } : {};
}

/** Contrastverhouding tussen twee hex-kleuren (WCAG). */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

// Beeldbewerking: de Deno-versie van ImageScript (de npm-versie werkt niet op Supabase).
// Pas laden wanneer een kaart gemaakt wordt, zodat de rest van de functie altijd werkt.
type Image = {
  width: number; height: number; bitmap: Uint8ClampedArray;
  clone(): Image; resize(w: number, h: number): Image; composite(i: Image, x: number, y: number): Image;
  encode(): Promise<Uint8Array>;
};
type ImageClass = { new (w: number, h: number): Image; decode(b: Uint8Array): Promise<unknown> };
let ImageLib: ImageClass | null = null;
async function imageLib(): Promise<ImageClass> {
  if (!ImageLib) ImageLib = (await import("https://deno.land/x/imagescript@1.3.0/mod.ts")).Image as ImageClass;
  return ImageLib;
}

// Afbeeldingen per zaak even onthouden (een functie blijft enkele minuten warm).
const imageCache = new Map<string, { at: number; files: Record<string, Uint8Array>; hasLogo: boolean }>();

async function fetchImage(url: string): Promise<Image | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const Img = await imageLib();
    const img = await Img.decode(new Uint8Array(await res.arrayBuffer()));
    return img instanceof Img ? img as Image : null;
  } catch {
    return null;
  }
}

/** Verkleint met gemiddelde per vlak (scherp en zonder gaten in dunne lijnen). */
async function downscale(img: Image, w: number, h: number): Promise<Image> {
  const Img = await imageLib();
  const out = new Img(w, h);
  const src = img.bitmap, dst = out.bitmap, sw = img.width, sh = img.height;
  const fx = sw / w, fy = sh / h;
  for (let y = 0; y < h; y++) {
    const y0 = y * fy, y1 = y0 + fy;
    for (let x = 0; x < w; x++) {
      const x0 = x * fx, x1 = x0 + fx;
      let r = 0, g = 0, b = 0, a = 0, area = 0;
      for (let sy = Math.floor(y0); sy < Math.min(sh, Math.ceil(y1)); sy++) {
        const wy = Math.min(y1, sy + 1) - Math.max(y0, sy);
        for (let sx = Math.floor(x0); sx < Math.min(sw, Math.ceil(x1)); sx++) {
          const wgt = wy * (Math.min(x1, sx + 1) - Math.max(x0, sx));
          const i = (sy * sw + sx) * 4, al = src[i + 3] * wgt;
          r += src[i] * al; g += src[i + 1] * al; b += src[i + 2] * al; a += al; area += wgt;
        }
      }
      const o = (y * w + x) * 4;
      if (a > 0) { dst[o] = r / a; dst[o + 1] = g / a; dst[o + 2] = b / a; }
      dst[o + 3] = area > 0 ? a / area : 0;
    }
  }
  return out;
}

/** Past een afbeelding in een kader van w x h (zonder vervormen, transparante rand). */
async function fit(img: Image, w: number, h: number, pad = false): Promise<Uint8Array> {
  const scale = Math.min(w / img.width, h / img.height, 1);
  const nw = Math.max(1, Math.round(img.width * scale));
  const nh = Math.max(1, Math.round(img.height * scale));
  const resized = scale < 1 ? await downscale(img, nw, nh) : img.clone().resize(nw, nh);
  if (!pad) return await resized.encode();
  const Img = await imageLib();
  const canvas = new Img(w, h);
  canvas.composite(resized, Math.round((w - nw) / 2), Math.round((h - nh) / 2));
  return await canvas.encode();
}

async function passImages(m: Merchant): Promise<{ files: Record<string, Uint8Array>; hasLogo: boolean }> {
  const key = `${m.id}:${m.branding.wallet_logo_url ?? ""}:${m.branding.logo_url ?? ""}`;
  const hit = imageCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit;

  const logoSrc = m.branding.wallet_logo_url ?? m.branding.logo_url;
  const rawLogo = logoSrc ? await fetchImage(logoSrc) : null;
  const logo = rawLogo ? cropToContent(keyOutBackground(rawLogo)) : null;
  const icon = rawLogo ?? await fetchImage(`${APP_URL}/icon-512.png`);
  if (!icon) throw new Error("Geen icoon gevonden voor de kaart");

  const files: Record<string, Uint8Array> = {};
  // Icoon (verplicht): vierkant, gebruikt in meldingen en op het vergrendelscherm.
  for (const [name, size] of [["icon.png", 29], ["icon@2x.png", 58], ["icon@3x.png", 87]] as const) {
    files[name] = await fit(icon, size, size, true);
  }
  // Logo: klein links bovenaan, met de naam van de zaak ernaast.
  if (logo) {
    for (const [name, k] of [["logo.png", 1], ["logo@2x.png", 2], ["logo@3x.png", 3]] as const) {
      files[name] = await fit(logo, 90 * k, 44 * k);
    }
  }
  const entry = { at: Date.now(), files, hasLogo: Boolean(logo) };
  imageCache.set(key, entry);
  return entry;
}

function hexRgb(hex: string | undefined, fallback: string): [number, number, number] {
  const h = /^#[0-9a-f]{6}$/i.test(hex ?? "") ? hex! : fallback;
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toHex = (c: number[]) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");

/** Effen achtergrond van een logo doorzichtig maken (kleur van de hoeken), met zachte randen. */
function keyOutBackground(img: Image): Image {
  const out = img.clone();
  const b = out.bitmap, w = out.width, h = out.height;
  const at = (x: number, y: number) => (y * w + x) * 4;
  const corners = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)];
  if (corners.some((i) => b[i + 3] < 250)) return out; // al doorzichtig
  const [r0, g0, b0] = [b[corners[0]], b[corners[0] + 1], b[corners[0] + 2]];
  const near = corners.every((i) => Math.abs(b[i] - r0) + Math.abs(b[i + 1] - g0) + Math.abs(b[i + 2] - b0) < 30);
  if (!near) return out; // geen effen achtergrond
  for (let i = 0; i < b.length; i += 4) {
    const d = Math.abs(b[i] - r0) + Math.abs(b[i + 1] - g0) + Math.abs(b[i + 2] - b0);
    if (d < 24) b[i + 3] = 0;
    else if (d < 90) b[i + 3] = Math.round(b[i + 3] * (d - 24) / 66);
  }
  return out;
}

/** Lege (doorzichtige) randen wegknippen. */
function cropToContent(img: Image): Image {
  const b = img.bitmap, w = img.width, h = img.height;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (b[(y * w + x) * 4 + 3] > 16) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return img;
  const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04);
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  // deno-lint-ignore no-explicit-any
  return (img as any).clone().crop(x0, y0, x1 - x0 + 1, y1 - y0 + 1) as Image;
}

/** Tekent een icoon van size x size: per pixel hoeveel hoofdkleur en hoeveel detailkleur (0 tot 1). */
function rasterIcon(shapes: IconShape[], size: number): Float32Array {
  const out = new Float32Array(size * size * 2), k = size / 100;
  for (const [detail, filled, width, flat] of shapes) {
    const p = flat.map((v) => v * k), half = width * k / 2;
    const xs = p.filter((_, i) => i % 2 === 0), ys = p.filter((_, i) => i % 2 === 1);
    const x0 = Math.max(0, Math.floor(Math.min(...xs) - half - 1)), x1 = Math.min(size - 1, Math.ceil(Math.max(...xs) + half + 1));
    const y0 = Math.max(0, Math.floor(Math.min(...ys) - half - 1)), y1 = Math.min(size - 1, Math.ceil(Math.max(...ys) + half + 1));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      // Afstand tot de dichtste lijn; bij een gevulde vorm telt binnenin positief.
      const px = x + 0.5, py = y + 0.5;
      let near = Infinity, inside = false;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const ax = p[i], ay = p[i + 1], vx = p[i + 2] - ax, vy = p[i + 3] - ay;
        const u = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1)));
        const dx = px - ax - u * vx, dy = py - ay - u * vy;
        near = Math.min(near, dx * dx + dy * dy);
        if (filled && ay > py !== ay + vy > py && px < vx * (py - ay) / vy + ax) inside = !inside;
      }
      const d = Math.sqrt(near);
      const cover = Math.min(1, Math.max(0, half + (inside ? d : -d) + 0.5));
      if (cover <= 0) continue;
      const o = (y * size + x) * 2;
      out[o] *= 1 - cover; out[o + 1] *= 1 - cover;
      out[o + detail] += cover;
    }
  }
  return out;
}

/**
 * Stempelrij als strip-afbeelding: gevulde rondjes voor behaalde stempels, open rondjes voor de rest,
 * met het icoon van de zaak (branding.stamp_icon) of een vinkje als er geen gekozen is.
 * Een sterretje staat bij de stempels die een beloning geven (enkel bij meer dan één beloning).
 * caption: de zin onder de stempels (zie captions).
 */
export async function stampStrip(m: Merchant, have: number, scale: number, caption?: Image): Promise<Uint8Array> {
  const W = 375 * scale, H = 144 * scale;
  const Img = await imageLib();
  const img = new Img(W, H);
  const b = img.bitmap;
  const bg = hexRgb(m.branding.primary_color, "#1B2F5E");
  const gold = hexRgb(m.branding.highlight_color ?? m.branding.accent_color, "#B8894F");
  const light = hexRgb(m.branding.accent_color, "#F4F0E7");
  // Details en sterretjes liggen op de hoofdkleur: een te donkere achtergrondkleur wordt crème.
  const detail = contrast(toHex(light), toHex(bg)) >= 3 ? light : hexRgb(undefined, "#F4F0E7");
  for (let i = 0; i < b.length; i += 4) { b[i] = bg[0]; b[i + 1] = bg[1]; b[i + 2] = bg[2]; b[i + 3] = 255; }

  const goal = Math.max(1, Math.min(m.stamp_goal, 30));
  const rows = goal <= 6 ? 1 : goal <= 16 ? 2 : 3;
  const perRow = Math.ceil(goal / rows);
  const below = caption ? caption.height + 8 * scale : 0;
  const cell = Math.min((W - 32 * scale) / perRow, (H - 20 * scale - below) / rows);
  const r = cell * 0.42, ring = Math.max(1.2 * scale, r * 0.05);
  const gridW = cell * perRow, gridH = cell * rows;
  const ox = (W - gridW) / 2, oy = (H - gridH - below) / 2;
  const iconSize = Math.round(r * 1.56);
  const key = m.branding.stamp_icon ?? "";
  const shapes = Object.hasOwn(STAMP_SHAPES, key) ? STAMP_SHAPES[key] : null;
  const icon = shapes && { filled: rasterIcon(shapes.filled, iconSize), outline: rasterIcon(shapes.outline, iconSize) };

  const blend = (x: number, y: number, color: number[], cover: number) => {
    if (cover <= 0 || x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4;
    for (let k = 0; k < 3; k++) b[i + k] = Math.round(b[i + k] * (1 - cover) + color[k] * cover);
  };
  const clamp = (v: number) => Math.min(1, Math.max(0, v));

  const circle = (cx: number, cy: number, filled: boolean) => {
    for (let y = Math.floor(cy - r - 2); y <= Math.ceil(cy + r + 2); y++) {
      for (let x = Math.floor(cx - r - 2); x <= Math.ceil(cx + r + 2); x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        const outer = clamp(r - d + 0.5);
        blend(x, y, gold, filled ? outer : outer * (0.07 + 0.53 * clamp(d - (r - ring) + 0.5)));
      }
    }
  };
  const drawIcon = (cx: number, cy: number, filled: boolean) => {
    const src = filled ? icon!.filled : icon!.outline, x0 = Math.round(cx - iconSize / 2), y0 = Math.round(cy - iconSize / 2);
    for (let y = 0; y < iconSize; y++) for (let x = 0; x < iconSize; x++) {
      const o = (y * iconSize + x) * 2, main = src[o], extra = src[o + 1], sum = main + extra;
      if (sum <= 0) continue;
      if (filled) blend(x0 + x, y0 + y, bg.map((v, k) => (v * main + detail[k] * extra) / sum), Math.min(1, sum));
      else blend(x0 + x, y0 + y, gold, 0.75 * main);
    }
  };
  /** Vinkje in de kleur van de kaart, voor zaken zonder eigen icoon. */
  const check = (cx: number, cy: number) => {
    const t = r * 0.1;
    const pts: [number, number][] = [[cx - r * 0.42, cy + r * 0.02], [cx - r * 0.12, cy + r * 0.32], [cx + r * 0.45, cy - r * 0.3]];
    const dist = (px: number, py: number, s: number) => {
      const [ax, ay] = pts[s], vx = pts[s + 1][0] - ax, vy = pts[s + 1][1] - ay;
      const u = clamp(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy));
      return Math.hypot(px - (ax + u * vx), py - (ay + u * vy));
    };
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      blend(x, y, bg, clamp(t - Math.min(dist(x + 0.5, y + 0.5, 0), dist(x + 0.5, y + 0.5, 1)) + 0.5));
    }
  };
  const star = (cx: number, cy: number, R: number, color: number[]) => {
    const pts = Array.from({ length: 10 }, (_, k) => {
      const a = -Math.PI / 2 + k * Math.PI / 5, q = k % 2 ? R * 0.5 : R;
      return [cx + q * Math.cos(a), cy + q * Math.sin(a)];
    });
    const inside = (x: number, y: number) => {
      let hit = false;
      for (let i = 0, j = 9; i < 10; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if (yi > y !== yj > y && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
      }
      return hit;
    };
    for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++) for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
      let cover = 0; // 4 x 4 punten per pixel, voor zachte randen
      for (let k = 0; k < 16; k++) if (inside(x + (k % 4 + 0.5) / 4, y + ((k >> 2) + 0.5) / 4)) cover += 1 / 16;
      blend(x, y, color, cover);
    }
  };
  const tiers = m.tiers ?? [];
  const milestones = new Set(tiers.length > 1 ? tiers.map((t) => t.threshold) : []);
  for (let n = 0; n < goal; n++) {
    const row = Math.floor(n / perRow), col = n % perRow;
    const inRow = row === rows - 1 ? goal - perRow * (rows - 1) : perRow;
    const rowOx = ox + (perRow - inRow) * cell / 2;
    const cx = rowOx + (col + 0.5) * cell, cy = oy + (row + 0.5) * cell, filled = n < have;
    circle(cx, cy, filled);
    if (icon) drawIcon(cx, cy, filled);
    else if (filled) check(cx, cy);
    if (milestones.has(n + 1)) {
      const sx = cx + r * 0.74, sy = cy - r * 0.74;
      star(sx, sy, r * 0.5, bg); // rand in de kleur van de kaart
      star(sx, sy, r * 0.32, detail);
    }
  }
  if (caption) img.composite(caption, Math.round((W - caption.width) / 2), Math.round(oy + gridH + 8 * scale));
  return await img.encode();
}

let fonts: { bold: Uint8Array; medium: Uint8Array } | null = null;
async function loadFonts() {
  if (!fonts) {
    const get = async (name: string) => {
      const res = await fetch(`${APP_URL}/fonts/${name}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      // Een onbekend adres geeft bij onze webapp een pagina terug, geen fout.
      if (!res.ok || bytes[0] !== 0 || bytes[1] !== 1) throw new Error(`Lettertype ${name} ontbreekt`);
      return bytes;
    };
    fonts = { bold: await get("Inter-Bold.ttf"), medium: await get("Inter-Medium.ttf") };
  }
  return fonts;
}

/** De zin onder de stempels als afbeelding, voor elke schaal. Een lange zin wordt kleiner, nooit afgekapt. */
export async function captions(m: Merchant, sentence: string): Promise<Image[]> {
  // deno-lint-ignore no-explicit-any
  const Img = await imageLib() as any;
  const { bold } = await loadFonts();
  const [r, g, b] = textOn(m.branding.primary_color).match(/\d+/g)!.map(Number);
  const ink = ((r << 24) | (g << 16) | (b << 8) | 255) >>> 0;
  const out: Image[] = [];
  for (const k of [1, 2, 3]) {
    const write = (size: number) => Img.renderText(bold, size * k, sentence, ink);
    const maxW = (375 - 32) * k;
    let text = await write(17);
    if (text.width > maxW) text = await write(Math.floor(17 * k * maxW / text.width) / k);
    out.push(text.width > maxW ? await downscale(text, maxW, Math.round(text.height * maxW / text.width)) : text);
  }
  return out;
}

/**
 * De lopende aanbieding op de plaats van de stempelrij. Een tik op de melding opent altijd de
 * kaart (Apple laat niets anders toe), dus daar moet de klant de volledige tekst meteen lezen.
 * Een tekstveld kan dat niet: een storeCard toont alle velden op één regel en kapt lange tekst af.
 */
export async function offerStrips(m: Merchant, title: string, text: string, until: string): Promise<Uint8Array[]> {
  // deno-lint-ignore no-explicit-any
  const Img = await imageLib() as any;
  const { bold, medium } = await loadFonts();
  const K = 3, W = 375 * K, H = 144 * K, maxW = W - 32 * K, maxH = H - 16 * K;
  const pack = ([r, g, b]: number[]) => ((r << 24) | (g << 16) | (b << 8) | 255) >>> 0;
  const bg = hexRgb(m.branding.primary_color, "#1B2F5E");
  const ink = pack(textOn(m.branding.primary_color).match(/\d+/g)!.map(Number));
  const accent = m.branding.highlight_color ?? m.branding.accent_color;
  const accentInk = accent && /^#[0-9a-f]{6}$/i.test(accent) && contrast(accent, m.branding.primary_color ?? "#1B2F5E") > 2.5
    ? pack(hexRgb(accent, "#B8894F")) : ink;

  // Het lettertype kent geen emoji's: weglaten in plaats van lege vakjes te tonen.
  const clean = (s: string) => s.replace(/[^\u0020-\u017F\u2010-\u2026\u20AC]/g, " ").replace(/\s+/g, " ").trim()
    .replace(/ %/g, "\u00A0%").replace(/€ /g, "€\u00A0"); // "20 %" en "€ 5" niet over twee regels
  const layout = { maxWidth: maxW, maxHeight: Infinity, wrapStyle: "word", verticalAlign: "left", horizontalAlign: "top", wrapHardBreaks: false };
  const write = (font: Uint8Array, size: number, s: string, color: number) => Img.renderText(font, size * K, clean(s), color, layout);

  // Zo groot mogelijk, en kleiner tot alles past.
  let parts: Image[] = [];
  const gap = 4 * K;
  const height = () => parts.reduce((h, p) => h + p.height, 0) + gap * (parts.length - 1);
  for (let k = 1; k >= 0.5; k -= 0.05) {
    parts = [
      await write(bold, Math.max(11, 13 * k), `T/M ${fullDate(until).toUpperCase()}`, accentInk),
      ...(clean(title) ? [await write(bold, 28 * k, title, ink)] : []),
      ...(clean(text) ? [await write(medium, 19 * k, text, ink)] : []),
    ];
    if (height() <= maxH && parts.every((p) => p.width <= maxW)) break;
  }

  const img = new Img(W, H) as Image;
  for (let i = 0; i < img.bitmap.length; i += 4) { img.bitmap[i] = bg[0]; img.bitmap[i + 1] = bg[1]; img.bitmap[i + 2] = bg[2]; img.bitmap[i + 3] = 255; }
  let y = Math.max(0, Math.round((H - height()) / 2));
  for (const p of parts) { img.composite(p, 16 * K, y); y += p.height + gap; }
  return [
    await (await downscale(img, 375, 144)).encode(), await (await downscale(img, 750, 288)).encode(), await img.encode(),
  ];
}

const photoCache = new Map<string, Uint8Array[]>();
/** De kaartfoto op de drie maten van de strip, gevuld en in het midden bijgesneden. Null als ze niet op te halen is. */
export async function photoStrips(url: string): Promise<Uint8Array[] | null> {
  const hit = photoCache.get(url);
  if (hit) return hit;
  const src = await fetchImage(url);
  if (!src) return null;
  // Het beheer snijdt de foto al bij op deze verhouding; dit vangt enkel een afwijkende foto op.
  const w = Math.min(src.width, Math.round(src.height * 375 / 144)), h = Math.min(src.height, Math.round(w * 144 / 375));
  // deno-lint-ignore no-explicit-any
  const cut = (src as any).crop(Math.floor((src.width - w) / 2), Math.floor((src.height - h) / 2), w, h) as Image;
  const strips: Uint8Array[] = [];
  for (const k of [1, 2, 3]) {
    const [tw, th] = [375 * k, 144 * k];
    strips.push(await (cut.width > tw ? await downscale(cut, tw, th) : cut.clone().resize(tw, th)).encode());
  }
  if (photoCache.size > 20) photoCache.clear();
  photoCache.set(url, strips);
  return strips;
}

let wwdrPem: string | null = null;
async function wwdr(): Promise<forge.pki.Certificate> {
  if (!wwdrPem) {
    const res = await fetch(WWDR_URL);
    if (!res.ok) throw new Error(`Apple-tussencertificaat ophalen mislukt (${res.status})`);
    const der = bytesToBinary(new Uint8Array(await res.arrayBuffer()));
    wwdrPem = forge.pki.certificateToPem(forge.pki.certificateFromAsn1(forge.asn1.fromDer(der)));
  }
  return forge.pki.certificateFromPem(wwdrPem);
}

function sha1Hex(data: Uint8Array): string {
  const md = forge.md.sha1.create();
  md.update(bytesToBinary(data));
  return md.digest().toHex();
}

/** Bouwt de volledige, ondertekende .pkpass. */
export async function buildPass(
  cfg: AppleConfig, m: Merchant, c: Customer, p: ApplePass,
): Promise<Uint8Array> {
  if (!isReady(cfg)) throw new Error("Apple Wallet is nog niet ingesteld");
  const { files: images } = await passImages(m);
  const have = Math.min(c.stamp_balance, m.stamp_goal);
  // Tijdens een aanbieding toont de kaart die in plaats van de stempelrij; het saldo blijft in de kop staan.
  const offer = currentOffer(p);
  let strips: Uint8Array[] | null = null;
  if (offer) {
    try {
      strips = await offerStrips(m, offer.title, offer.body, offer.until);
    } catch (e) {
      console.warn("aanbieding op de kaart tekenen mislukt", e); // dan de gewone kaart
    }
  }
  // Lukt de foto niet, dan krijgt de klant gewoon de kaart met de getekende stempelrij.
  const offerOnStrip = Boolean(strips);
  if (!strips && hasPhoto(m)) strips = await photoStrips(m.branding.card_photo_url!);
  const photo = hasPhoto(m) && Boolean(strips);
  const sentence = strips ? null : stripSentence(m, c);
  let texts: Image[] | null = null;
  if (sentence) {
    try {
      texts = await captions(m, sentence);
    } catch (e) {
      console.warn("zin onder de stempels tekenen mislukt", e); // dan staat het in de velden
    }
  }
  const [strip1, strip2, strip3] = strips ??
    [await stampStrip(m, have, 1, texts?.[0]), await stampStrip(m, have, 2, texts?.[1]), await stampStrip(m, have, 3, texts?.[2])];
  const files: Record<string, Uint8Array> = {
    "pass.json": new TextEncoder().encode(JSON.stringify(passJson(cfg, m, c, p, offerOnStrip, Boolean(texts), photo))),
    ...images,
    "strip.png": strip1,
    "strip@2x.png": strip2,
    "strip@3x.png": strip3,
  };
  const manifest: Record<string, string> = {};
  for (const [name, data] of Object.entries(files)) manifest[name] = sha1Hex(data);
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));

  const cert = forge.pki.certificateFromPem(cfg.cert_pem!);
  const key = forge.pki.privateKeyFromPem(cfg.private_key_pem!);
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(bytesToBinary(manifestBytes));
  p7.addCertificate(cert);
  p7.addCertificate(await wwdr());
  p7.addSigner({
    key,
    certificate: cert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      // deno-lint-ignore no-explicit-any
      { type: forge.pki.oids.signingTime, value: new Date() as any },
    ],
  });
  p7.sign({ detached: true });
  const signature = binaryToBytes(forge.asn1.toDer(p7.toAsn1()).getBytes());

  return zipSync({ ...files, "manifest.json": manifestBytes, signature }, { level: 6 });
}

// ---------------------------------------------------------------------------
// Updates naar de iPhones (APNs, met de .p8-sleutel)
// ---------------------------------------------------------------------------

async function importEcKey(pem: string): Promise<CryptoKey> {
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")), (ch) => ch.charCodeAt(0));
  return crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}

function b64url(data: Uint8Array | string): string {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  return btoa(bytesToBinary(bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

let apnsJwt: { token: string; at: number; kid: string } | null = null;
async function apnsToken(cfg: AppleConfig): Promise<string> {
  // Apple wil een nieuw token tussen 20 en 60 minuten.
  if (apnsJwt && apnsJwt.kid === cfg.apns_key_id && Date.now() - apnsJwt.at < 40 * 60_000) return apnsJwt.token;
  const head = b64url(JSON.stringify({ alg: "ES256", kid: cfg.apns_key_id }));
  const body = b64url(JSON.stringify({ iss: cfg.team_id, iat: Math.floor(Date.now() / 1000) }));
  const key = await importEcKey(cfg.apns_key_p8!);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(`${head}.${body}`)));
  apnsJwt = { token: `${head}.${body}.${b64url(sig)}`, at: Date.now(), kid: cfg.apns_key_id! };
  return apnsJwt.token;
}

/** Vraagt de iPhones van deze klant om de kaart opnieuw op te halen. Geeft het aantal geslaagde pushes. */
export async function pushUpdate(admin: SupabaseClient, cfg: AppleConfig, customerId: string): Promise<number> {
  if (!cfg.apns_key_id || !cfg.apns_key_p8 || !cfg.team_id || !cfg.pass_type_id) return 0;
  const { data: regs } = await admin.from("apple_registrations").select("device_id, push_token").eq("customer_id", customerId);
  if (!regs?.length) return 0;
  const token = await apnsToken(cfg);
  let ok = 0;
  for (const r of regs) {
    try {
      const res = await fetch(`https://api.push.apple.com/3/device/${encodeURIComponent(r.push_token)}`, {
        method: "POST",
        headers: { authorization: `bearer ${token}`, "apns-topic": cfg.pass_type_id, "content-type": "application/json" },
        body: "{}",
      });
      if (res.ok) ok++;
      else {
        const text = await res.text();
        console.warn("APNs", res.status, text.slice(0, 200));
        if (res.status === 410 || /BadDeviceToken|Unregistered/.test(text)) {
          await admin.from("apple_registrations").delete().eq("device_id", r.device_id).eq("customer_id", customerId);
        }
      }
    } catch (e) {
      console.warn("APNs niet bereikbaar", e);
    }
  }
  return ok;
}

// ---------------------------------------------------------------------------

export function bytesToBinary(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s;
}

export function binaryToBytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function randomToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

/** Korte, ondertekende downloadlink: geldig 10 minuten, zonder het geheime token zelf. */
export async function downloadSig(authToken: string, serial: string, exp: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(authToken), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${serial}.${exp}`)));
  return b64url(sig);
}
