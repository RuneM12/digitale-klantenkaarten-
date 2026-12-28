// Digitale stempelkaart: bv. 10 vakjes, waarvan er "balance" ingekleurd zijn.
// milestones: stempels die een beloning geven, met een cadeautje in het vakje.
export function StampGrid({ balance, goal, color, milestones = [] }: {
  balance: number; goal: number; color: string; milestones?: number[];
}) {
  return (
    <div className="stamps" role="img" aria-label={`${balance} van ${goal} stempels`}>
      {Array.from({ length: goal }, (_, i) => (
        <span
          key={i}
          className={i < balance ? "stamp filled" : "stamp"}
          style={i < balance ? { background: color, borderColor: color } : { borderColor: color }}
        >
          {i < balance ? "✓" : milestones.includes(i + 1) ? "🎁" : i + 1}
        </span>
      ))}
    </div>
  );
}
