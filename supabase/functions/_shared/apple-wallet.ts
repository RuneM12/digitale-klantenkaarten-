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

export function passJson(cfg: AppleConfig, m: Merchant, c: Customer, p: ApplePass, hasLogoImage: boolean) {
  const toGo = Math.max(0, m.stamp_goal - c.stamp_balance);
  const bg = m.branding.primary_color ?? "#1B2F5E";
  const back: Record<string, unknown>[] = [];
  // Een gewijzigd bericht geeft een melding op het toestel (changeMessage).
  back.push({
    key: "bericht",
    label: "Laatste bericht",
    value: p.last_message ?? `Welkom bij ${m.name}!`,
    changeMessage: "%@",
  });
  back.push({
    key: "online",
    label: "Uw kaart online",
    value: `${APP_URL}/s/${m.slug}`,
    attributedValue: `<a href="${APP_URL}/s/${m.slug}">Open uw stempelkaart</a>`,
  });
  if (m.branding.tagline) back.push({ key: "zaak", label: m.name, value: m.branding.tagline });

  return {
    formatVersion: 1,
    passTypeIdentifier: cfg.pass_type_id,
    teamIdentifier: cfg.team_id,
    serialNumber: c.id,
    authenticationToken: p.auth_token,
    webServiceURL: webServiceUrl(),
    organizationName: m.name,
    description: `Stempelkaart ${m.name}`,
    ...(hasLogoImage ? {} : { logoText: m.name }),
    backgroundColor: rgb(bg, "#1B2F5E"),
    foregroundColor: textOn(bg),
    labelColor: textOn(bg),
    sharingProhibited: true,
    storeCard: {
      headerFields: [{ key: "tegoed", label: "BELONING", value: c.reward_credits, textAlignment: "PKTextAlignmentRight" }],
      primaryFields: [{ key: "stempels", label: "STEMPELS", value: `${c.stamp_balance} / ${m.stamp_goal}` }],
      secondaryFields: [{ key: "naam", label: "KLANT", value: c.first_name }],
      auxiliaryFields: [{
        key: "status",
        label: c.reward_credits > 0 ? "UW BELONING WACHT" : "NOG TE SPAREN",
        value: c.reward_credits > 0
          ? "Toon deze kaart aan de kassa"
          : `${toGo} ${toGo === 1 ? "stempel" : "stempels"}`,
      }],
      backFields: back,
    },
  };
}

// Beeldbewerking: de Deno-versie van ImageScript (de npm-versie werkt niet op Supabase).
// Pas laden wanneer een kaart gemaakt wordt, zodat de rest van de functie altijd werkt.
type Image = {
  width: number; height: number;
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

/** Past een afbeelding in een kader van w x h (zonder vervormen, transparante rand). */
async function fit(img: Image, w: number, h: number, pad = false): Promise<Uint8Array> {
  const scale = Math.min(w / img.width, h / img.height);
  const nw = Math.max(1, Math.round(img.width * scale));
  const nh = Math.max(1, Math.round(img.height * scale));
  const resized = img.clone().resize(nw, nh);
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
  const logo = logoSrc ? await fetchImage(logoSrc) : null;
  const icon = logo ?? await fetchImage(`${APP_URL}/icon-512.png`);
  if (!icon) throw new Error("Geen icoon gevonden voor de kaart");

  const files: Record<string, Uint8Array> = {};
  // Icoon (verplicht): vierkant, gebruikt in meldingen en op het vergrendelscherm.
  for (const [name, size] of [["icon.png", 29], ["icon@2x.png", 58], ["icon@3x.png", 87]] as const) {
    files[name] = await fit(icon, size, size, true);
  }
  if (logo) {
    for (const [name, w, h] of [["logo.png", 160, 50], ["logo@2x.png", 320, 100], ["logo@3x.png", 480, 150]] as const) {
      files[name] = await fit(logo, w, h);
    }
  }
  const entry = { at: Date.now(), files, hasLogo: Boolean(logo) };
  imageCache.set(key, entry);
  return entry;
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
export async function buildPass(cfg: AppleConfig, m: Merchant, c: Customer, p: ApplePass): Promise<Uint8Array> {
  if (!isReady(cfg)) throw new Error("Apple Wallet is nog niet ingesteld");
  const { files: images, hasLogo } = await passImages(m);
  const files: Record<string, Uint8Array> = {
    "pass.json": new TextEncoder().encode(JSON.stringify(passJson(cfg, m, c, p, hasLogo))),
    ...images,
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
