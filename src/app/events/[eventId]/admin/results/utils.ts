// UI text: English; Code comments: English

export function formatPercent(n: number | undefined | null): string {
  // Returns em dash for invalid values; whole percent without decimals
  if (typeof n !== "number" || !isFinite(n)) return "—";
  return `${(n * 100).toFixed(0)}%`;
}

export function formatScore(n: number | undefined | null): string {
  // Returns em dash for invalid values; fixed to 2 decimals
  if (typeof n !== "number" || !isFinite(n)) return "—";
  return n.toFixed(2);
}
