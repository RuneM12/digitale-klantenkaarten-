// Verjaardag als twee korte vakjes (dag / maand) om zelf te typen.
// Het geboortejaar vragen we niet: het is niet nodig en wel persoonlijk.

export type BirthdayParts = { day: string; month: string };

export const emptyBirthday: BirthdayParts = { day: "", month: "" };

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
    if (v.length === max) focusNext(target);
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
      </div>
    </fieldset>
  );
}

function focusNext(input: HTMLInputElement) {
  const fields = Array.from(input.closest(".birthday-fields")?.querySelectorAll("input") ?? []);
  fields[fields.indexOf(input) + 1]?.focus();
}

/** We bewaren geen geboortejaar. De databasekolom is een datum, dus 2000 is een vast jaar zonder betekenis (schrikkeljaar, dus 29 februari kan). */
const FIXED_YEAR = 2000;

/** "2000-MM-DD", of null als de dag niet bestaat. */
export function parseBirthday({ day, month }: BirthdayParts): string | null {
  const d = Number(day), m = Number(month);
  if (!d || !m) return null;
  const date = new Date(Date.UTC(FIXED_YEAR, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${FIXED_YEAR}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

export function splitBirthday(iso: string | null): BirthdayParts {
  if (!iso) return emptyBirthday;
  const [, month, day] = iso.split("-");
  return { day, month };
}

export function formatBirthday(iso: string | null) {
  if (!iso) return "–";
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
}
