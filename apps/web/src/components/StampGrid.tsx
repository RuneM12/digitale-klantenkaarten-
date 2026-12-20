// Digitale stempelkaart: bv. 10 vakjes, waarvan er "balance" ingekleurd zijn.
export function StampGrid({ balance, goal, color }: { balance: number; goal: number; color: string }) {
  return (
    <div className="stamps" role="img" aria-label={`${balance} van ${goal} stempels`}>
      {Array.from({ length: goal }, (_, i) => (
        <span
          key={i}
          className={i < balance ? "stamp filled" : "stamp"}
          style={i < balance ? { background: color, borderColor: color } : { borderColor: color }}
        >
          {i < balance ? "✓" : i + 1}
        </span>
      ))}
    </div>
  );
}
