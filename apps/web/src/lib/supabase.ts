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

// Aparte sessie voor de klantenpagina. Zo kan een handelaar op dezelfde
// laptop ingelogd blijven terwijl hij de klantenpagina demonstreert.
export const customerClient = createClient(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "klantenkaart-klant" },
});

/** Leesbare foutmelding uit een databasefout. */
export function errorText(error: { message?: string } | null | undefined, fallback = "Er liep iets mis.") {
  return error?.message && !/^(JWT|fetch|Failed)/i.test(error.message) ? error.message : fallback;
}
