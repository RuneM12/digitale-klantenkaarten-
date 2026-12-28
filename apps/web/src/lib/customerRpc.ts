import { customerClient, errorText } from "./supabase";

// Een gsm in een winkel verliest soms even de verbinding. Een oproep kan dan minutenlang blijven hangen
// zonder antwoord of fout. Daarom: een grens per poging, en daarna vanzelf opnieuw.
// Enkel voor functies die veilig twee keer mogen lopen (lezen, of request_stamp: die geeft een open
// aanvraag gewoon terug). Zie docs/decisions/0021.
const ATTEMPT_MS = [4000, 5000, 7000];
const PAUSE_MS = 500;

export const NO_CONNECTION = "Geen verbinding. Kijk uw internet even na en probeer het opnieuw.";

type Result = { data: any; error: string | null };

/** onRetry: loopt telkens een nieuwe poging start, om de klant te laten weten dat we bezig blijven. */
export async function customerRpc(name: string, args: Record<string, unknown>, onRetry?: () => void): Promise<Result> {
  for (let attempt = 0; attempt < ATTEMPT_MS.length; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, PAUSE_MS));
      onRetry?.();
    }
    const abort = new AbortController();
    let timer = 0;
    // Naast het afbreken ook zelf stoppen met wachten: vóór het versturen kan ook de sessie blijven hangen.
    const timeout = new Promise<null>((resolve) => {
      timer = window.setTimeout(() => { abort.abort(); resolve(null); }, ATTEMPT_MS[attempt]);
    });
    const result = await Promise.race([
      customerClient.rpc(name, args).abortSignal(abort.signal).then((r) => r, () => null),
      timeout,
    ]);
    window.clearTimeout(timer);
    // status 0: er kwam geen antwoord van de server. Elk echt antwoord, ook een fout, is definitief.
    if (result && result.status !== 0) {
      return { data: result.data, error: result.error ? errorText(result.error) : null };
    }
  }
  return { data: null, error: NO_CONNECTION };
}
