// Google Wallet: aanmelden met het serviceaccount en de klantenkaart opbouwen.
// De sleutel staat als geheim GOOGLE_WALLET_SA_JSON in Supabase (nooit in de code).
// Zie https://developers.google.com/wallet/retail/loyalty-cards

import { APP_URL } from "./app-url.ts";
import { quoteOfTheDay } from "./quotes.ts";
import { cardQr, hasPhoto, POWERED_BY, stampRow } from "./card.ts";
import { howToSave, isRewardMessage, nextTier, readyText, toGoText, type Tier } from "./rewards.ts";

export { APP_URL };

export const ISSUER_ID = Deno.env.get("GOOGLE_WALLET_ISSUER_ID") ?? "3388000000023259651";
const API = "https://walletobjects.googleapis.com/walletobjects/v1";

type ServiceAccount = { client_email: string; private_key: string; token_uri: string };

export type Merchant = {
  id: string;
  slug: string;
  name: string;
  stamp_goal: number;
  near_reward_threshold: number;
  /** 1 stempel per volle schijf van dit bedrag; null = de kassa kiest zelf. */
  euro_per_stamp?: number | null;
  /** Beloningen van laag naar hoog; de laatste hoort bij de volle kaart. */
  tiers?: Tier[];
  branding: {
    primary_color?: string; accent_color?: string; highlight_color?: string;
    tagline?: string; wallet_logo_url?: string; logo_url?: string;
    website_url?: string; review_url?: string; daily_quote?: boolean;
    /** Icoon in de stempelrij van de Apple-kaart (sleutel uit stamp-icons.ts); leeg = vinkje. */
    stamp_icon?: string;
    /** Foto bovenaan de kaart. Ingevuld = de indeling met foto, emoji-stempels en QR-code (zie card.ts). */
    card_photo_url?: string;
    /** Emoji voor een behaalde stempel, enkel op de kaart met foto. */
    stamp_emoji?: string;
  };
};
export type Customer = {
  id: string; first_name: string; stamp_balance: number; reward_credits: number;
  /** Verdiende beloningen die nog openstaan, oudste eerst. */
  rewards?: string[];
  welcome_gift?: string | null;
  /** Per open beloning in `rewards`: kreeg de klant ze als los cadeau van de zaak? */
  gifts?: boolean[];
};

function serviceAccount(): ServiceAccount {
  const raw = Deno.env.get("GOOGLE_WALLET_SA_JSON");
  if (!raw) throw new Error("GOOGLE_WALLET_SA_JSON ontbreekt");
  return JSON.parse(raw.replace(/^\uFEFF/, "").trim());
}

function b64url(data: ArrayBuffer | Uint8Array | string): string {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function signRs256(sa: ServiceAccount, claims: Record<string, unknown>): Promise<string> {
  const pem = sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = b64url(JSON.stringify(claims));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64url(sig)}`;
}

let cachedToken: { token: string; until: number } | null = null;

async function accessToken(): Promise<string> {
  if (cachedToken && cachedToken.until > Date.now() + 60_000) return cachedToken.token;
  const sa = serviceAccount();
  const now = Math.floor(Date.now() / 1000);
  const assertion = await signRs256(sa, {
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/wallet_object.issuer",
    aud: sa.token_uri,
    iat: now,
    exp: now + 3600,
  });
  const res = await fetch(sa.token_uri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!res.ok) throw new Error(`Google-aanmelding mislukt (${res.status})`);
  const data = await res.json();
  cachedToken = { token: data.access_token, until: Date.now() + data.expires_in * 1000 };
  return cachedToken.token;
}

export async function walletApi(method: string, path: string, body?: unknown): Promise<Response> {
  return fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// Id's mogen enkel letters, cijfers, punt, _ en - bevatten.
export const classId = (m: Merchant) => `${ISSUER_ID}.zaak-${m.slug}`;
export const objectId = (c: Customer) => `${ISSUER_ID}.klant-${c.id}`;

// Volgorde: apart Wallet-logo, dan het opgeladen logo (Huisstijl-scherm), anders een algemeen icoon.
function logoUrl(m: Merchant, assetBase: string): string {
  return m.branding.wallet_logo_url ?? m.branding.logo_url ?? `${assetBase}/icon-512.png`;
}

export function loyaltyClass(m: Merchant, assetBase: string) {
  return {
    id: classId(m),
    issuerName: m.name,
    programName: "Klantenkaart",
    programLogo: {
      sourceUri: { uri: logoUrl(m, assetBase) },
      contentDescription: { defaultValue: { language: "nl-BE", value: `Logo ${m.name}` } },
    },
    hexBackgroundColor: m.branding.primary_color ?? "#1B2F5E",
    reviewStatus: "UNDER_REVIEW",
    multipleDevicesAndHoldersAllowedStatus: "ONE_USER_ALL_DEVICES",
    localizedIssuerName: { defaultValue: { language: "nl-BE", value: m.name } },
    // Google bepaalt zelf waar de foto staat. De rij met stempels zetten we vooraan op de kaart.
    ...(hasPhoto(m) ? {
      heroImage: {
        sourceUri: { uri: m.branding.card_photo_url! },
        contentDescription: { defaultValue: { language: "nl-BE", value: `Foto ${m.name}` } },
      },
      classTemplateInfo: {
        cardTemplateOverride: {
          cardRowTemplateInfos: [{
            oneItem: { item: { firstValue: { fields: [{ fieldPath: "object.textModulesData['stempels']" }] } } },
          }],
        },
      },
    } : {}),
  };
}

/** De velden van de kaart die veranderen bij elke stempel. */
export function cardState(m: Merchant, c: Customer) {
  const next = nextTier(m, c.stamp_balance);
  const toGo = next.threshold - c.stamp_balance;
  const ready = readyText(c);
  return {
    barcode: { type: "QR_CODE", value: cardQr(c.id), alternateText: POWERED_BY },
    loyaltyPoints: {
      label: "Stempels",
      balance: { string: `${c.stamp_balance} / ${m.stamp_goal}` },
    },
    secondaryLoyaltyPoints: {
      label: "Beloning tegoed",
      balance: { int: c.reward_credits + (c.welcome_gift ? 1 : 0) },
    },
    textModulesData: [...(hasPhoto(m) ? [{
      id: "stempels",
      header: `${c.stamp_balance} van ${m.stamp_goal} stempels`,
      body: stampRow(m, c.stamp_balance),
    }] : []), {
      id: "status",
      header: ready ? "Klaar voor u" : "Nog te sparen",
      body: ready
        ? `${ready}. Toon deze kaart aan de kassa${c.welcome_gift ? " bij uw aankoop" : ""}.`
        : `${toGoText(toGo, next.title)}.`,
    }, ...((m.tiers?.length ?? 0) > 1 ? [{ id: "spaar", header: "Zo spaart u", body: howToSave(m) }] : []),
    ...(m.branding.daily_quote ? [{ id: "quote", header: "Quote van de dag", body: quoteOfTheDay() }] : [])],
    linksModuleData: cardLinks(m),
    ...(m.branding.website_url ? { appLinkData: websiteButton(m.branding.website_url) } : {}),
  };
}

/** Knop naar de website op de voorkant van de kaart. */
function websiteButton(url: string) {
  return {
    webAppLinkInfo: { appTarget: { targetUri: { uri: url, description: "Bezoek onze website" } } },
    displayText: { defaultValue: { language: "nl-BE", value: "Bezoek onze website" } },
  };
}

/** Links op de kaart: online kaart, en (indien ingesteld) website en reviews van de zaak. */
export function cardLinks(m: Merchant) {
  const uris = [{ id: "kaart", uri: `${APP_URL}/s/${m.slug}`, description: "Mijn klantenkaart online" }];
  if (m.branding.website_url) uris.push({ id: "website", uri: m.branding.website_url, description: "Bezoek onze website" });
  if (m.branding.review_url) uris.push({ id: "reviews", uri: m.branding.review_url, description: "Laat een review achter" });
  return { uris };
}

export function loyaltyObject(m: Merchant, c: Customer) {
  return {
    id: objectId(c),
    classId: classId(m),
    state: "ACTIVE",
    accountId: c.id.slice(0, 8).toUpperCase(),
    accountName: c.first_name,
    ...cardState(m, c),
  };
}

/** Maakt de kaartsoort van de zaak aan als die nog niet bestaat (of zet het logo juist). */
export async function ensureClass(m: Merchant, assetBase: string): Promise<void> {
  const id = classId(m);
  const wanted = loyaltyClass(m, assetBase);
  const res = await walletApi("GET", `/loyaltyClass/${encodeURIComponent(id)}`);
  if (res.status === 404) {
    const ins = await walletApi("POST", "/loyaltyClass", wanted);
    if (!ins.ok) throw new Error(`Kaartsoort aanmaken mislukt (${ins.status}): ${(await ins.text()).slice(0, 300)}`);
    return;
  }
  if (!res.ok) throw new Error(`Kaartsoort ophalen mislukt (${res.status})`);
  const current = await res.json();
  // Logo, naam of kleur gewijzigd? Bijwerken (bv. van testadres naar het echte adres).
  const prodLogo = logoUrl(m, APP_URL);
  const curLogo = current.programLogo?.sourceUri?.uri;
  const logoOk = curLogo === prodLogo || curLogo === wanted.programLogo.sourceUri.uri && assetBase !== APP_URL;
  const photoOk = (current.heroImage?.sourceUri?.uri ?? "") === (m.branding.card_photo_url ?? "");
  if (!logoOk || !photoOk || current.programName !== wanted.programName || current.issuerName !== m.name || current.hexBackgroundColor !== wanted.hexBackgroundColor) {
    // reviewStatus moet mee: zonder die waarde weigert Google (400) elke wijziging aan een goedgekeurde kaartsoort.
    const up = await walletApi("PATCH", `/loyaltyClass/${encodeURIComponent(id)}`,
      // Foto weggehaald: null, zodat ook de oude foto en indeling verdwijnen.
      { heroImage: null, classTemplateInfo: null, ...wanted });
    if (!up.ok) console.warn("kaartsoort bijwerken mislukt", up.status, (await up.text()).slice(0, 200));
  }
}

/** Link "Toevoegen aan Google Wallet" (bevat de kaart zelf, ondertekend). */
export async function saveUrl(m: Merchant, c: Customer, origin: string): Promise<string> {
  const sa = serviceAccount();
  const jwt = await signRs256(sa, {
    iss: sa.client_email,
    aud: "google",
    typ: "savetowallet",
    iat: Math.floor(Date.now() / 1000),
    origins: [origin],
    payload: { loyaltyObjects: [loyaltyObject(m, c)] },
  });
  return `https://pay.google.com/gp/v/save/${jwt}`;
}

/** Heeft de klant de kaart nu in zijn Google Wallet? Google houdt `hasUsers` zelf bij. */
export async function isSaved(c: Customer): Promise<boolean> {
  const res = await walletApi("GET", `/loyaltyObject/${encodeURIComponent(objectId(c))}`);
  if (res.status === 404) return false;
  if (!res.ok) throw new Error(`Kaart ophalen mislukt (${res.status})`);
  return (await res.json()).hasUsers === true;
}

/** Werkt het saldo op de kaart bij. Geeft false als de klant de kaart (nog) niet bewaarde. */
export async function updateObject(m: Merchant, c: Customer): Promise<boolean> {
  // Zonder website: null, zodat een oude knop van de kaart verdwijnt.
  const res = await walletApi("PATCH", `/loyaltyObject/${encodeURIComponent(objectId(c))}`,
    { appLinkData: null, ...cardState(m, c) });
  if (res.status === 404) return false;
  if (!res.ok) throw new Error(`Kaart bijwerken mislukt (${res.status}): ${(await res.text()).slice(0, 200)}`);
  return true;
}

/** Haalt "U verdiende …" van de kaart zodra de beloning gegeven is. Andere berichten blijven staan; geen melding. */
export async function removeRewardMessages(objId: string): Promise<void> {
  const path = `/loyaltyObject/${encodeURIComponent(objId)}`;
  const res = await walletApi("GET", path);
  if (!res.ok) return console.warn("berichten ophalen mislukt", res.status);
  const messages: { header?: string; body?: string }[] = (await res.json()).messages ?? [];
  const keep = messages.filter((m) => !isRewardMessage(m.header ?? "", m.body ?? ""));
  if (keep.length === messages.length) return;
  const up = await walletApi("PATCH", path, { messages: keep });
  if (!up.ok) console.warn("oud bericht weghalen mislukt", up.status, (await up.text()).slice(0, 200));
}

/**
 * Een bericht met melding op de kaart. Google beperkt dit tot 3 per dag per kaart.
 * Met `endsAt` (ISO-datum) verdwijnt het bericht daarna vanzelf van de kaart.
 */
export async function addMessage(objId: string, header: string, body: string, endsAt?: string): Promise<boolean> {
  const res = await walletApi("POST", `/loyaltyObject/${encodeURIComponent(objId)}/addMessage`, {
    message: {
      id: `bericht-${Date.now()}`,
      header,
      body,
      messageType: "TEXT_AND_NOTIFY",
      ...(endsAt ? { displayInterval: { end: { date: endsAt } } } : {}),
    },
  });
  if (!res.ok) console.warn("bericht op kaart mislukt", res.status, (await res.text()).slice(0, 200));
  return res.ok;
}
