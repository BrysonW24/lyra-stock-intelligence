/** "US$412m", "US$1.5bn", "US$1.05tn", never a sign: the words beside it say a loss. */
export function moneyWords(dollars: number): string {
  const size = Math.abs(dollars);
  // The next unit up starts where rounding would print a thousand of this one.
  if (size >= 999.95e9) return `US$${(size / 1e12).toFixed(2)}tn`;
  if (size >= 999.5e6) return `US$${(size / 1e9).toFixed(1)}bn`;
  if (size >= 9.95e6) return `US$${(size / 1e6).toFixed(0)}m`;
  if (size >= 999.5e3) return `US$${(size / 1e6).toFixed(1)}m`;
  return `US$${Math.round(size).toLocaleString('en-US')}`;
}
