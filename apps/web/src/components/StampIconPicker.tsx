import { useId, type CSSProperties } from "react";
import { STAMP_GROUPS, STAMP_ICONS } from "../lib/stampIcons";

type Colors = { color: string; background: string; detail: string };

/** Keuze van het stempel-icoon, per soort zaak. Zonder keuze blijft het een vinkje. */
export function StampIconPicker({ value, onChange, ...colors }: Colors & {
  value: string | undefined; onChange: (icon: string | undefined) => void;
}) {
  const name = useId();
  const option = (key: string, label: string, use: string) => (
    <label key={key}>
      <input type="radio" name={name} checked={(value ?? "") === key} onChange={() => onChange(key || undefined)} />
      <StampIconView icon={key} {...colors} />
      {label}
      <span className="muted">{use}</span>
    </label>
  );
  return (
    <details className="stamp-picker">
      <summary>
        <StampIconView icon={value ?? ""} {...colors} />
        <span>{(value && STAMP_ICONS[value]?.label) || "Vinkje"}</span>
        <span className="stamp-change">Icoon kiezen</span>
      </summary>
      <div className="stamp-icons">{option("", "Vinkje", "Standaard")}</div>
      {STAMP_GROUPS.map((group) => (
        <div key={group} role="group" aria-label={group}>
          <p className="stamp-group">{group}</p>
          <div className="stamp-icons">
            {Object.entries(STAMP_ICONS).filter(([, i]) => i.group === group).map(([key, i]) => option(key, i.label, i.use))}
          </div>
        </div>
      ))}
    </details>
  );
}

/** Gevulde stempel zoals op de Wallet-kaart. De tekening komt uit onze eigen code, nooit van een gebruiker. */
function StampIconView({ icon, color, background, detail }: {
  icon: string; color: string; background: string; detail: string;
}) {
  const drawing = STAMP_ICONS[icon]?.filled
    ?? '<path d="M27 51L43 67L74 34" fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>';
  return (
    <span className="stamp-icon" aria-hidden="true"
          style={{ background, color, "--detail": detail } as CSSProperties}>
      <svg viewBox="0 0 100 100" dangerouslySetInnerHTML={{ __html: drawing }} />
    </span>
  );
}
