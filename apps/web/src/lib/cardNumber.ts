/** Klantnummer uit wat de kassa intikte of scande ("482 913" mag ook). Null als het geen nummer is. */
export function cardNumber(text: string): string | null {
  const digits = text.replace(/\s/g, "");
  return /^[1-9]\d{5}$/.test(digits) ? digits : null;
}

/** 482913 wordt "482 913", zoals op de Wallet-kaart. */
export const showNumber = (n: string) => `${n.slice(0, 3)} ${n.slice(3)}`;
