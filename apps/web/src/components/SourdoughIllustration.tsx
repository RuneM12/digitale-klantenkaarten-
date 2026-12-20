// Eigen lijntekening van twee zuurdesembroden met een korenaar (origineel getekend voor de demozaak).
// Kleur via "color"; de broden zijn gevuld met een lichte, dekkende tint van dezelfde kleur.
export function SourdoughIllustration({ color, width = 220 }: { color: string; width?: number }) {
  return (
    <svg viewBox="0 0 240 120" width={width} height={(width * 120) / 240} aria-hidden="true"
         fill="none" stroke={color} strokeLinecap="round" strokeLinejoin="round">
      {/* Korenaar achteraan */}
      <g strokeWidth="2">
        <path d="M118 112 C 121 80, 126 52, 136 22" />
        {[30, 42, 54, 66].map((y, i) => (
          <g key={y}>
            <path d={`M${133 - i * 2.6} ${y} q -11 -3 -14 -13 q 11 2 14 13 z`} fill={color} fillOpacity="0.18" />
            <path d={`M${134 - i * 2.6} ${y} q 11 -5 12 -15 q -10 4 -12 15 z`} fill={color} fillOpacity="0.18" />
          </g>
        ))}
        <path d="M136 22 q 2 -8 6 -12" />
      </g>

      {/* Langwerpig brood (batard) links, met één lange schuine insnijding */}
      <g strokeWidth="2.4">
        <path d="M14 92 C 10 70, 40 50, 86 48 C 124 46, 140 64, 136 84 C 133 100, 110 108, 74 108 C 38 108, 17 104, 14 92 Z"
              style={{ fill: `color-mix(in srgb, ${color} 14%, white)` }} />
        <path d="M34 88 C 52 70, 82 60, 118 62" />
        <path d="M38 91 C 56 75, 84 66, 116 67" strokeWidth="1.2" opacity="0.7" />
        {/* bloemstrepen */}
        <path d="M30 100 l 6 -3 M48 103 l 6 -3 M66 104 l 6 -3 M100 101 l 6 -3" strokeWidth="1.2" opacity="0.6" />
      </g>

      {/* Rond brood (boule) rechts, met bladmotief */}
      <g strokeWidth="2.4">
        <path d="M134 98 C 128 66, 152 38, 186 38 C 220 38, 232 64, 228 90 C 225 106, 206 112, 182 112 C 156 112, 137 108, 134 98 Z"
              style={{ fill: `color-mix(in srgb, ${color} 14%, white)` }} />
        {/* middennerf van het blad */}
        <path d="M158 96 C 170 80, 188 64, 210 52" />
        {/* zijnerven */}
        {[0, 1, 2, 3].map((i) => {
          const x = 166 + i * 11;
          const y = 87 - i * 8.5;
          return (
            <g key={i} strokeWidth="1.6">
              <path d={`M${x} ${y} q -2 -11 -10 -16`} />
              <path d={`M${x} ${y} q 10 2 16 -4`} />
            </g>
          );
        })}
        <path d="M150 104 l 6 -2 M200 106 l 6 -3 M214 98 l 5 -3" strokeWidth="1.2" opacity="0.6" />
      </g>
    </svg>
  );
}
