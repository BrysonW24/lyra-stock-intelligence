const TONE = { up: 'text-positive', down: 'text-negative-soft', flat: 'text-ink-2' } as const;

/** The price and the day's move on a row that leads with the score: "US$52.30 +2.4% Thu". Nothing at all for a row with no price. */
export function RowQuote({ price, move }: { price: string; move: { text: string; tone: keyof typeof TONE } | null }) {
  if (price === '-' && !move) return null;
  return (
    <span data-quote className="block tabular-nums text-ink-2">
      {price}
      {move ? <> <span className={TONE[move.tone]}>{move.text.replace(/\n/g, ' · ')}</span></> : null}
    </span>
  );
}
