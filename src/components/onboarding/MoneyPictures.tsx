import { ChartKeys, seriesSlots, SplitBar, type ChartKey } from '@/components/ScreenKitCharts';
import { RangeBar } from '@/components/ScreenKitPlan';
import { formatWholeMoney } from '@/lib/format';
import { largestBeside, type HeldAndCash, type HeldBook } from '@/lib/held-and-cash';
import { SetupCard } from './SetupScreen';

/** Whose prices a worth is at and which close, under the picture that is drawn from it. */
const PricesFrom = ({ words }: { words?: string | null }) => (words ? <p data-held-prices className="text-small text-ink-3">{words}</p> : null);

/** The cash typed, beside what is held: one bar with a colour a holding, and the cash as its hollow end. Nothing with no sum. */
export function HeldAndCashCard({ sum, currency, cash, prices }: { sum: HeldAndCash | null; currency: string; cash: number; prices?: string | null }) {
  if (!sum) return null;
  const slots = seriesSlots(sum.parts.map((part) => part.symbol));
  const slotOf = (symbol: string) => slots.get(symbol) ?? 'other';
  const own = sum.parts.filter((part) => slotOf(part.symbol) !== 'other');
  const rest = sum.parts.length - own.length;
  const keys: ChartKey[] = [...own.map((part) => ({ name: part.symbol, slot: slotOf(part.symbol) })), ...(rest > 0 ? [{ name: `${rest} more`, slot: 'other' as const }] : [])];
  const share = (value: number) => `${Math.round((value / (sum.held + cash)) * 100)}%`;
  const cashWords = formatWholeMoney(cash, currency);
  return (
    <SetupCard title="Held and cash, together" sub={`${formatWholeMoney(sum.held, currency)} held · ${cashWords} cash`}>
      <div className="grid gap-[8px] px-[16px] pb-[12px]">
        <SplitBar
          label={[...sum.parts.map((part) => `${part.symbol} ${share(part.value)}`), `cash ${share(cash)}`].join(', ')}
          parts={[...sum.parts.map((part) => ({ name: part.symbol, share: part.value, tone: slotOf(part.symbol) })), { name: 'Cash', share: cash, tone: 'off' as const }]}
        />
        <div className="flex flex-wrap gap-x-[12px] gap-y-[4px]">
          <ChartKeys keys={keys} label="Holdings in the bar" />
          <p className="inline-flex min-h-[24px] items-center text-small font-semibold tabular-nums text-ink">Cash {cashWords}</p>
        </div>
        <PricesFrom words={prices} />
        {sum.rate ? <p className="text-small text-ink-3">{`Rate, ${sum.rate.asOf}${sum.rate.source ? `: ${sum.rate.source}` : ''}`}</p> : null}
      </div>
    </SetupCard>
  );
}

/** The largest holding on a track, with a mark at the most one may be: amber past it, grey within it or before one is chosen. */
export function LargestAgainstLimit({ largest, limit, prices }: { largest: HeldBook['largest']; limit?: number; prices?: string | null }) {
  if (!largest) return null;
  const { said, past } = largestBeside(largest.share, limit);
  return (
    <div className="grid gap-[8px]">
      <RangeBar
        label={`${largest.symbol} is ${said}% of what you hold${limit === undefined ? '' : `, ${past ? 'past' : 'not past'} your ${limit}%`}`}
        fills={[{ name: `${largest.symbol} is`, share: largest.share / 100, tone: past ? 'accent' : 'quiet', figure: `${said}% today` }]}
        mark={limit === undefined ? null : { at: limit / 100, name: 'The mark is your', figure: `${limit}%` }}
      />
      <PricesFrom words={prices} />
    </div>
  );
}
