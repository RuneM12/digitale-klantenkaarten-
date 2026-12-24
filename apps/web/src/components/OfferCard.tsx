import type { Offer } from "../lib/offer";

// De aanbieding die de zaak stuurde, bovenaan de klantenpagina. Hier komt de klant uit na een tik op de melding.
export function OfferCard({ offer, color }: { offer: Offer; color: string }) {
  const until = new Date(`${offer.show_until}T12:00:00`).toLocaleDateString("nl-BE", { day: "numeric", month: "long" });
  return (
    <section className="offer-card" style={{ borderColor: color }} aria-label="Nieuws van de zaak">
      <span className="offer-kicker" style={{ color }}>Nieuws, t/m {until}</span>
      <h2>{offer.title}</h2>
      <p>{offer.body}</p>
    </section>
  );
}
