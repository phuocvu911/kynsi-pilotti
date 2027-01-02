// A supplier's lead time, in words.
export function arrives(days: number): string {
  if (days === 0) return "Arrives the same day";
  return days === 1 ? "Arrives in 1 day" : `Arrives in ${days} days`;
}
