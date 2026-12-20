import "@fontsource/playfair-display/latin-600.css";
import "@fontsource/allura/latin-400.css";
import { SourdoughIllustration } from "./SourdoughIllustration";

export type LogoText = { title: string; subtitle?: string; illustration?: "sourdough" };

// Tekstlogo van een zaak: naam in serif-hoofdletters, eronder een regel in sierschrift
// tussen dunne lijntjes. Lettertypes worden zelf gehost (geen Google Fonts, GDPR).
export function TextLogo({ logo, color, accent, size = "large" }: {
  logo: LogoText;
  color: string;
  accent?: string;
  size?: "large" | "small";
}) {
  return (
    <div className={`text-logo ${size}`} style={{ color }}>
      {logo.illustration === "sourdough" && size === "large" && (
        <SourdoughIllustration color={accent ?? color} width={200} />
      )}
      <span className="text-logo-title">{logo.title}</span>
      {logo.subtitle && (
        <span className="text-logo-sub" style={{ color: accent ?? color }}>
          <span className="line" style={{ background: accent ?? color }} />
          {logo.subtitle}
          <span className="line" style={{ background: accent ?? color }} />
        </span>
      )}
    </div>
  );
}
