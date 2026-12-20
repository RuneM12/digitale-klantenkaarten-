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
