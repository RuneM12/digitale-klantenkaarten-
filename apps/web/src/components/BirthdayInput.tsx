// Verjaardag als drie korte vakjes (dag / maand / jaar) om zelf te typen.
// Een datumkiezer is op een gsm lastig om een geboortejaar te kiezen.

export type BirthdayParts = { day: string; month: string; year: string };

export const emptyBirthday: BirthdayParts = { day: "", month: "", year: "" };

export function BirthdayInput({ value, onChange, required = true, legend, hint }: {
  value: BirthdayParts;
  onChange: (v: BirthdayParts) => void;
  required?: boolean;
  legend: string;
  hint?: string;
}) {
  function set(part: keyof BirthdayParts, raw: string, max: number, target: HTMLInputElement) {
    const v = raw.replace(/\D/g, "").slice(0, max);
    onChange({ ...value, [part]: v });
    if (v.length === max && part !== "year") focusNext(target);
  }
  return (
    <fieldset className="birthday">
      <legend>{legend} {hint && <span className="muted small">{hint}</span>}</legend>
      <div className="birthday-fields">
        <label>
          <span className="visually-hidden">Dag</span>
          <input required={required} inputMode="numeric" autoComplete="bday-day" placeholder="DD" maxLength={2}
                 value={value.day} onChange={(e) => set("day", e.target.value, 2, e.target)} />
        </label>
        <span aria-hidden="true">/</span>
        <label>
          <span className="visually-hidden">Maand</span>
          <input required={required} inputMode="numeric" autoComplete="bday-month" placeholder="MM" maxLength={2}
                 value={value.month} onChange={(e) => set("month", e.target.value, 2, e.target)} />
        </label>
        <span aria-hidden="true">/</span>
        <label>
          <span className="visually-hidden">Jaar</span>
          <input required={required} inputMode="numeric" autoComplete="bday-year" placeholder="JJJJ" maxLength={4}
                 className="year" value={value.year} onChange={(e) => set("year", e.target.value, 4, e.target)} />
        </label>
      </div>
    </fieldset>
  );
}

function focusNext(input: HTMLInputElement) {
  const fields = Array.from(input.closest(".birthday-fields")?.querySelectorAll("input") ?? []);
  fields[fields.indexOf(input) + 1]?.focus();
}

/** "JJJJ-MM-DD", of null als de datum niet bestaat of in de toekomst ligt. */
export function parseBirthday({ day, month, year }: BirthdayParts): string | null {
  const d = Number(day), m = Number(month), y = Number(year);
  if (year.length !== 4 || !d || !m || y < 1900) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  if (date.getTime() > Date.now()) return null;
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

export function splitBirthday(iso: string | null): BirthdayParts {
  if (!iso) return emptyBirthday;
  const [year, month, day] = iso.split("-");
  return { day, month, year };
}

export function formatBirthday(iso: string | null) {
  if (!iso) return "–";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}
