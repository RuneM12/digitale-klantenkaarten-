import { supabase } from "./supabase";

// Gedeeld door de beheerschermen Huisstijl en Klantenpagina.

const MAX_BYTES = 2 * 1024 * 1024;
const TYPES = ["image/png", "image/jpeg", "image/webp"];

async function upload(slug: string, kind: "logo" | "cover" | "kaart", blob: Blob): Promise<string> {
  const ext = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
  const path = `${slug}/${kind}-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from("logos").upload(path, blob, {
    contentType: blob.type, cacheControl: "31536000", upsert: false,
  });
  if (error) throw new Error("Opladen mislukt. Probeer het opnieuw.");
  return supabase.storage.from("logos").getPublicUrl(path).data.publicUrl;
}

/** Logo opladen; geeft het openbare adres terug. Fouten hebben een leesbare tekst. */
export async function uploadLogo(slug: string, file: File): Promise<string> {
  if (!TYPES.includes(file.type)) throw new Error("Kies een PNG-, JPG- of WebP-bestand.");
  if (file.size > MAX_BYTES) throw new Error("Het logo mag max. 2 MB zijn.");
  return upload(slug, "logo", file);
}

/** Omslagfoto verkleinen in de browser (gsm-foto's zijn vaak 5 MB of meer) en opladen. */
export async function uploadCover(slug: string, file: File): Promise<string> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("Deze foto kan niet gelezen worden. Kies een JPG-, PNG- of WebP-bestand.");
  }
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff"; // JPG kent geen doorzichtigheid
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.82));
  if (!blob || blob.size > MAX_BYTES) throw new Error("Deze foto is te groot. Kies een kleinere foto.");
  return upload(slug, "cover", blob);
}

/** Verhouding van de foto op de Apple Wallet-kaart, op de scherpste maat (375 x 144 punten, maal 3). */
const CARD_PHOTO = { width: 1125, height: 432 };

/** Kaartfoto bijsnijden in de browser. focus: 0 = boven- of linkerkant van de foto, 1 = onder- of rechterkant. */
export async function cropCardPhoto(file: File, focus: number): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("Deze foto kan niet gelezen worden. Kies een JPG-, PNG- of WebP-bestand.");
  }
  const { width, height } = CARD_PHOTO;
  const scale = Math.max(width / bitmap.width, height / bitmap.height);
  const w = bitmap.width * scale, h = bitmap.height * scale;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, (width - w) * focus, (height - h) * focus, w, h);
  bitmap.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.88));
  if (!blob) throw new Error("Deze foto kon niet bijgesneden worden. Kies een andere foto.");
  return blob;
}

export const uploadCardPhoto = (slug: string, photo: Blob) => upload(slug, "kaart", photo);

/** Bestaande Wallet-kaarten bijwerken na een wijziging. False als niet alles lukte. */
export async function syncWalletCards(merchantId: string): Promise<boolean> {
  // De Google Wallet-kaartsoort meteen meenemen (bestaande kaarten krijgen zo ook het nieuwe logo).
  const { error: walletError } = await supabase.functions.invoke("customer-wallet", {
    body: { action: "admin-sync-class", merchant_id: merchantId },
  });
  // Quote van de dag meteen op de bestaande kaarten zetten, of eraf halen.
  const { data: quote, error: quoteError } = await supabase.functions.invoke("daily-quote", {
    body: { merchant_id: merchantId },
  });
  return !walletError && !quoteError && Boolean(quote?.ok);
}
