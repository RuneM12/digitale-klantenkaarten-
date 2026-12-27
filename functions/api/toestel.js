// Cloudflare Pages Function: POST /api/toestel
//
// Herkent de gsm van een klant opnieuw als de browser zijn sessie vergat (Safari wist opslag die
// JavaScript zette na 7 dagen zonder bezoek). De cookie wordt door de server gezet en is HttpOnly:
// JavaScript kan ze niet lezen. De database bewaart enkel een hash. Zie docs/decisions/0013.
const COOKIE = "__Host-toestel";
const MAX_AGE = 400 * 24 * 60 * 60; // 400 dagen, het maximum dat browsers toelaten
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export async function onRequestPost({ request, env }) {
  const authorization = request.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return reply({ error: "Geen sessie" }, 401);

  const known = readCookie(request.headers.get("Cookie") ?? "");
  const token = known ?? newToken();

  const res = await fetch(`${env.VITE_SUPABASE_URL}/rest/v1/rpc/customer_device`, {
    method: "POST",
    headers: { apikey: env.VITE_SUPABASE_ANON_KEY, Authorization: authorization, "Content-Type": "application/json" },
    body: JSON.stringify({ p_token: token }),
  });
  if (!res.ok) {
    console.warn("customer_device mislukt", res.status);
    return reply({ error: "Onthouden mislukt" }, res.status === 401 ? 401 : 502);
  }
  const { remembered, restored } = await res.json();

  // Wie nog geen kaart heeft, krijgt geen cookie.
  return reply({ restored }, 200, remembered
    ? { "Set-Cookie": `${COOKIE}=${token}; Path=/; Max-Age=${MAX_AGE}; Secure; HttpOnly; SameSite=Lax` }
    : {});
}

function readCookie(header) {
  for (const part of header.split(";")) {
    const [name, value] = part.trim().split("=");
    if (name === COOKIE && TOKEN_RE.test(value ?? "")) return value;
  }
  return null;
}

/** 32 willekeurige bytes als base64url. */
function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function reply(body, status, headers = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}
