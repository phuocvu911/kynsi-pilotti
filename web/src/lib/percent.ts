import { inputToCents } from "@/lib/money";

// Percentages are whole hundredths of a percent, so that 55.5% is exactly 5550.

export function formatPercentage(basisPoints: number): string {
  return `${(basisPoints / 100).toLocaleString("fi-FI")} %`;
}

// Reads 50, 55,5 or 55.25. Anything else, or more than 100, is null.
export function inputToBasisPoints(text: string): number | null {
  // Hundredths of a percent are typed the same way as cents.
  const basisPoints = inputToCents(text);
  return basisPoints !== null && basisPoints <= 10000 ? basisPoints : null;
}

// What opening or closing a percentage form is called.
export const percentageAction = (open: boolean, list: unknown[]) =>
  open ? "Close" : list.length > 0 ? "Change" : "Set";
