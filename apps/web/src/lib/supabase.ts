import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  throw new Error("VITE_SUPABASE_URL en VITE_SUPABASE_ANON_KEY ontbreken. Zie apps/web/.env.example.");
}

// De anon/publishable key mag in de browser: wat iemand mag zien,
// wordt in de database zelf bepaald (Row Level Security).
export const supabase = createClient(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

// Safari kan de opslag wissen terwijl de klantenpagina openstaat. Zonder sessie weigert de database dan
// alles ("permission denied"). Daarom ook een kopie in het geheugen van de open pagina. Zie docs/decisions/0024.
const memory = new Map<string, string>();
const customerStorage = {
  getItem(key: string): string | null {
    let stored: string | null = null;
    try { stored = localStorage.getItem(key); } catch { /* opslag geblokkeerd */ }
    if (stored !== null) return stored;
    const kept = memory.get(key) ?? null;
    if (kept !== null) try { localStorage.setItem(key, kept); } catch { /* opslag geblokkeerd */ }
    return kept;
  },
  setItem(key: string, value: string) {
    memory.set(key, value);
    try { localStorage.setItem(key, value); } catch { /* opslag geblokkeerd */ }
  },
  removeItem(key: string) {
    memory.delete(key);
    try { localStorage.removeItem(key); } catch { /* opslag geblokkeerd */ }
  },
};

// Aparte sessie voor de klantenpagina. Zo kan een handelaar op dezelfde
// laptop ingelogd blijven terwijl hij de klantenpagina demonstreert.
export const customerClient = createClient(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "klantenkaart-klant", storage: customerStorage },
});

/** Leesbare foutmelding uit een databasefout. */
export function errorText(error: { message?: string } | null | undefined, fallback = "Er liep iets mis.") {
  // Technische weigering van de database: betekent dat de sessie weg is.
  if (/^permission denied/i.test(error?.message ?? "")) return "Uw sessie is verlopen. Herlaad de pagina en probeer het opnieuw.";
  return error?.message && !/^(JWT|fetch|Failed)/i.test(error.message) ? error.message : fallback;
}
