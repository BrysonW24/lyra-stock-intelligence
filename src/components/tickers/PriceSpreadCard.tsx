import { PlainRow, Notice } from '@/components/ScreenKit';
import { SeriesDot, SplitBar, type SeriesSlot } from '@/components/ScreenKitCharts';
import { SKELETON } from '@/components/phone/Figure';
import { TryAgain } from '@/components/TryAgain';
import { MIN_OTHERS, othersFrom, priceFrom, times } from '@/lib/price-context';
import { getPriceSpread, type SpreadAnswer } from '@/lib/price-context-live';
import { halfWords, leftOutCount, spreadColumns, spreadNotes, spreadTitle, type LeftOutWhy, type PriceSpread } from '@/lib/price-spread';
import { CompanyCard } from './CompanyCard';

export const COUNTED_TITLE = 'Who is counted';
const WAITING_TITLE = 'Price against profit';
export const countedHref = (symbol: string) => `/tickers/${encodeURIComponent(symbol)}/counted`;

/** The picture's height over its line, a dot's size, and the most one dot rises over the last. */
const HEIGHT = 108;
const DOT = 8;
const RISE = 9.5;

/**
 * Each other company as a dot over its figure, the middle half behind them and the company's own line, as
 * free-cash-and-price-spread-v3.html draws it. A crowded column sets its dots closer, so it is never cut short.
 */
function SpreadPicture({ symbol, spread, half }: { symbol: string; spread: PriceSpread; half: { from: number; to: number } }) {
  const drawn = spreadColumns(spread, half);
  const rise = Math.min(RISE, (HEIGHT - DOT - 2) / Math.max(1, ...drawn.counts.map((count) => count - 1)));
  const columns = drawn.counts.length;
  const flips = drawn.own > 60;
  return (
    <div
      role="img"
      aria-label={`${spread.others.length} other companies by price in years of ${spread.measure}. Half sit between ${halfWords(half).replace(' to ', ' and ')}. ${symbol} is at ${times(spread.value)}.`}
      data-spread-picture
    >
      <div className="relative h-[20px]">
        <span data-spread-own className="absolute bottom-0 whitespace-nowrap text-sub font-bold tabular-nums text-ink" style={flips ? { right: `${(100 - drawn.own).toFixed(1)}%` } : { left: `${drawn.own.toFixed(1)}%` }}>{symbol} {times(spread.value)}</span>
      </div>
      <div className="relative border-b border-line-strong" style={{ height: HEIGHT }}>
        <span data-spread-half className="absolute inset-y-0 rounded-[6px] bg-well" style={{ left: `${drawn.half.from.toFixed(1)}%`, width: `${Math.max(0, drawn.half.to - drawn.half.from).toFixed(1)}%` }} />
        {drawn.counts.flatMap((count, column) =>
          Array.from({ length: count }, (_, at) => (
            <span key={`${column}-${at}`} data-spread-dot className="absolute ml-[-4px] h-[8px] w-[8px] rounded-full bg-series-1 opacity-55" style={{ left: `${(((column + 0.5) / columns) * 100).toFixed(1)}%`, bottom: `${(2 + at * rise).toFixed(1)}px` }} />
          )),
        )}
        <span data-spread-line className="absolute inset-y-0 ml-[-1.5px] w-[3px] bg-series-2" style={{ left: `${drawn.own.toFixed(1)}%` }} />
      </div>
      <div className="relative h-[20px]">
        {drawn.ticks.map(({ label, at }, index) => (
          <span key={label} className="absolute bottom-0 whitespace-nowrap text-small tabular-nums text-ink-3" style={index === 0 ? { left: 0 } : index === drawn.ticks.length - 1 ? { right: 0 } : { left: `${at.toFixed(1)}%`, transform: 'translateX(-50%)' }}>{label}</span>
        ))}
      </div>
    </div>
  );
}

const KEY = 'inline-flex min-h-[24px] items-center gap-[6px]';

/** Where the figures came from and the days they were stored. The others' days are their own. */
function StoredWhen({ spread }: { spread: PriceSpread }) {
  const from = priceFrom(spread);
  const others = spread.context ? othersFrom(spread.context) : null;
  return (
    <>
      {from ? <p>{from}</p> : null}
      {others ? <p>{others.charAt(0).toUpperCase() + others.slice(1)}</p> : null}
    </>
  );
}

/** "34.6 years of profit, near the middle": the price among the others. `linked` is off on the page its last row opens. */
export function PriceSpreadView({ symbol, answer, linked = true }: { symbol: string; answer: SpreadAnswer; linked?: boolean }) {
  if (answer.state === 'failed') return (
    <CompanyCard title={WAITING_TITLE}>
      <Notice kind="trouble" headline="The other companies did not load." lines={['No middle is shown without them.']} />
      <TryAgain />
    </CompanyCard>
  );
  if (answer.state === 'no-figure') return (
    <CompanyCard title={WAITING_TITLE}>
      <p className="text-sub text-ink-2">Lyra has no figure for {symbol} from the last week that it can compare.</p>
    </CompanyCard>
  );
  const { spread } = answer;
  const { context, half, others } = spread;
  const out = leftOutCount(spread);
  const row = linked ? { chevron: true, href: countedHref(symbol) } : {};
  if (!context || !half) return (
    <CompanyCard title={spreadTitle(spread)}>
      <div className="text-sub text-ink-2">
        <p>{others.length === 1 ? '1 other has' : `${others.length} others have`} a usable figure.</p>
        <p>Lyra needs {MIN_OTHERS} before it names a middle.</p>
      </div>
      {out ? <ul className="-mb-[12px] border-t border-line"><PlainRow tall name={`${out} left out, and why`} {...row} /></ul> : null}
    </CompanyCard>
  );
  return (
    <CompanyCard title={spreadTitle(spread)}>
      <SpreadPicture symbol={symbol} spread={spread} half={half} />
      <ul aria-label="In the picture" className="flex flex-wrap gap-x-[12px] gap-y-[4px] text-small text-ink-2">
        <li className={KEY}><SeriesDot slot={0} />One company</li>
        <li className={KEY}><span aria-hidden className="h-[12px] w-[12px] shrink-0 rounded-[3px] border border-line-strong bg-well" />Middle half, {halfWords(half)}</li>
      </ul>
      <ul className="divide-y divide-line border-y border-line">
        <PlainRow tall name="Middle of the others" value={`${times(context.middle)} years`} />
        <PlainRow tall name={`${others.length} others compared`} second={out ? `${out} left out, and why` : 'None left out'} {...row} />
      </ul>
      <div className="text-xs text-ink-3">
        {spreadNotes(spread).map((note) => <p key={note}>{note}</p>)}
        <StoredWhen spread={spread} />
      </div>
    </CompanyCard>
  );
}

const WHY: ReadonlyArray<{ why: LeftOutWhy; name: string; second?: string; slot: SeriesSlot }> = [
  { why: 'loss', name: 'Made no profit', second: 'A loss has no years of profit', slot: 3 },
  { why: 'none', name: 'No figure stored', slot: 6 },
  { why: 'old', name: 'Stored over a week ago', second: 'Too far from today\u2019s price', slot: 'other' },
  { why: 'differ', name: 'Two figures disagree', second: 'Stored on the same day', slot: 4 },
];

/** Every other company accounted for: compared, or left out and why. A reason nobody has is not listed. */
export function CountedView({ answer }: { answer: SpreadAnswer }) {
  if (answer.state !== 'ready') return null;
  const { spread } = answer;
  const compared = spread.others.length;
  const shown = WHY.filter(({ why }) => spread.leftOut[why] > 0);
  const title = `${compared} of ${compared + leftOutCount(spread)} others compared`;
  return (
    <CompanyCard title={title}>
      <SplitBar
        label={[`Compared ${compared}`, ...shown.map(({ why, name }) => `${name} ${spread.leftOut[why]}`)].join(', ')}
        parts={[{ name: 'Compared', share: compared, tone: 0 }, ...shown.map(({ why, name, slot }) => ({ name, share: spread.leftOut[why], tone: slot }))]}
      />
      <ul className="divide-y divide-line border-b border-line">
        <PlainRow tall lead={<SeriesDot slot={0} />} name="Compared" value={String(compared)} />
        {shown.map(({ why, name, second, slot }) => <PlainRow key={why} tall lead={<SeriesDot slot={slot} />} name={name} second={second} value={String(spread.leftOut[why])} />)}
      </ul>
      <div className="text-xs text-ink-3">
        <p>Left out is never counted as nought.</p>
        <StoredWhen spread={spread} />
      </div>
    </CompanyCard>
  );
}

/** What the card's place shows while the other companies are read. */
export function PriceSpreadLoading() {
  return (
    <CompanyCard title={WAITING_TITLE} busy>
      <span aria-hidden className={`block h-[148px] w-full ${SKELETON}`} />
      <span aria-hidden className={`block h-[24px] w-[60%] ${SKELETON}`} />
      <span aria-hidden className={`block h-[104px] w-full ${SKELETON}`} />
      <span aria-hidden className={`block h-[64px] w-full ${SKELETON}`} />
    </CompanyCard>
  );
}

/** On the stock page, after what it is worth: is this price unusual among the other companies? */
export async function PriceSpreadOnPage({ symbol }: { symbol: string }) {
  return <PriceSpreadView symbol={symbol} answer={await getPriceSpread(symbol)} />;
}

/** One tap down: who is counted. A laptop has room for the picture beside it. With nothing to count, the reason stands alone. */
export async function CountedPage({ symbol }: { symbol: string }) {
  const answer = await getPriceSpread(symbol);
  if (answer.state !== 'ready') return <PriceSpreadView symbol={symbol} answer={answer} linked={false} />;
  return (
    <div className="grid items-start gap-[16px] xl:grid-cols-[3fr_2fr]">
      <div className="min-w-0 max-xl:hidden"><PriceSpreadView symbol={symbol} answer={answer} linked={false} /></div>
      <div className="min-w-0"><CountedView answer={answer} /></div>
    </div>
  );
}

/** "TXN · price against profit", once the measure is read. */
export async function CountedSub({ symbol }: { symbol: string }) {
  const answer = await getPriceSpread(symbol);
  return <>{answer.state === 'ready' ? `${symbol} · price against ${answer.spread.measure}` : symbol}</>;
}
