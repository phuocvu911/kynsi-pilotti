// Amounts are whole cents, so that adding them up is exact.

const euros = new Intl.NumberFormat("fi-FI", { style: "currency", currency: "EUR" });

export function formatEuros(cents: number): string {
  return euros.format(cents / 100);
}

// Writes cents the way the owner types them, such as 240,50.
export function centsToInput(cents: number): string {
  return `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, "0")}`;
}

// Reads 1310, 1 310,5 or 1310.50. Anything else is null, such as 1.310, which could mean either.
export function inputToCents(text: string): number | null {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(text.replaceAll(/\s/g, ""));
  return match && Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}
