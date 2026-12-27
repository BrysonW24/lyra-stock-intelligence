/**
 * The pictures of a pretend order (practice-account-orders-v3.html): what each kind does, its price against the days
 * before it, and how long it waits. The reader's own price is always the dashed blue line, named on the chart.
 */
import type { ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { ICON } from '@/components/ScreenKit';
import { FootDays } from '@/components/ScreenKitCharts';
import { markWords, priceMarks, priceWords } from '@/components/tickers/candles';
import { dayInWords } from '@/lib/local-day';
import type { OrderBar } from '@/lib/trading/practice-orders';

/** "8 Mar". */
export const dayAndMonth = (day: string) => dayInWords(day).replace(/^\S+ /, '');

export type OrderKind = 'market' | 'limit';
const KINDS: Record<OrderKind, { name: string; line: string }> = {
  market: { name: 'Market', line: 'Buys now, at the latest price.' },
  limit: { name: 'Limit', line: 'Waits, then buys at your price or less.' },
};

function KindPicture({ kind }: { kind: OrderKind }) {
  const line = 'stroke-series-1';
  return (
    <svg aria-hidden width="108" height="72" viewBox="0 0 108 72" className="shrink-0" strokeLinejoin="round" strokeLinecap="round">
      {kind === 'market' ? (
        <>
          <path d="M4 50 24 42 44 52 66 36 86 38" fill="none" className={line} strokeWidth={2.5} />
          <circle cx="86" cy="38" r="6" className="fill-ink stroke-panel" strokeWidth={2} />
          <text x="86" y="22" textAnchor="middle" className="fill-ink-2 text-small">Now</text>
        </>
      ) : (
        <>
          <path d="M4 50H104" fill="none" className="stroke-blue-info" strokeWidth={1.5} strokeDasharray="5 4" />
          <path d="M4 18 24 25 44 14 66 33 86 50" fill="none" className={line} strokeWidth={2.5} />
          <circle cx="86" cy="50" r="6" className="fill-ink stroke-panel" strokeWidth={2} />
          <text x="4" y="67" className="fill-blue-info text-small font-semibold">Your price</text>
        </>
      )}
    </svg>
  );
}

/** One kind of order: its picture, its name and what it does. `picked` is the one in use, which a press changes. */
export function KindRow({ kind, picked = false, disabled, onClick }: { kind: OrderKind; picked?: boolean; disabled?: boolean; onClick: () => void }) {
  const { name, line } = KINDS[kind];
  const Mark = picked ? ChevronDown : ChevronRight;
  return (
    <li className="border-b border-line last:border-b-0">
      <button type="button" onClick={onClick} disabled={disabled} aria-label={picked ? `${name}. ${line} Change the kind of order` : undefined} className="flex min-h-[88px] w-full items-center gap-3 py-2 text-left transition hover:bg-panel">
        <KindPicture kind={kind} />
        <span className="min-w-0 flex-1">
          <span className="block text-[16px] font-semibold leading-6 text-ink">{name}</span>
          <span className="block text-sub text-ink-2">{line}</span>
        </span>
        <Mark aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
      </button>
    </li>
  );
}

/** Where the gridlines go for these prices with the reader's own among them, and whether that one fits. */
function scaleOf(prices: number[], limit: number | null) {
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  // A price typed far under the days would press them all into one flat line, so it is said in words in place of that.
  const fits = limit !== null && low - limit <= Math.max(high - low, low * 0.02) * 1.5 && limit <= high;
  const marks = priceMarks(fits ? Math.min(low, limit) : low, high);
  const top = marks[0]!;
  const bottom = marks[marks.length - 1]!;
  return { marks, fits, y: (price: number) => ((top - price) / (top - bottom || 1)) * 100 };
}

/**
 * The frame every chart of an order shares: round prices down the right, days along the foot, and the reader's price
 * dashed across from `from` percent along. The words for it sit under the line, or over it at the foot of the chart.
 */
function Frame({ height, marks, y, limit, from = 0, days, children, foot }: {
  height: string; marks: number[]; y: (price: number) => number; limit: number | null; from?: number; days?: string[]; children: ReactNode; foot?: ReactNode;
}) {
  const at = limit === null ? null : y(limit);
  return (
    <div className={`${foot ? 'pb-[40px]' : 'pb-[24px]'} pr-[48px]`}>
      <div className={`relative ${height}`}>
        <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          {marks.map((mark) => <line key={mark} x1="0" x2="100" y1={y(mark).toFixed(2)} y2={y(mark).toFixed(2)} className="stroke-line" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
        </svg>
        {children}
        {at === null ? null : (
          <>
            <span aria-hidden data-your-price className="absolute right-0 border-t-[1.5px] border-dashed border-blue-info" style={{ top: `${at.toFixed(2)}%`, left: `${from}%` }} />
            <span aria-hidden className={`absolute whitespace-nowrap rounded-[4px] bg-panel px-[2px] text-small font-semibold text-blue-info ${at > 80 ? '-translate-y-[calc(100%+3px)]' : 'translate-y-[4px]'}`} style={{ top: `${at.toFixed(2)}%`, left: `${from}%` }}>Your price</span>
          </>
        )}
        {marks.map((mark) => <span key={mark} aria-hidden className="absolute left-full -translate-y-1/2 whitespace-nowrap pl-[10px] text-small tabular-nums text-ink-3" style={{ top: `${y(mark).toFixed(2)}%` }}>{markWords(mark, marks)}</span>)}
        {days ? <FootDays days={days} /> : null}
        {foot}
      </div>
    </div>
  );
}

/** A figure for each day as a line, with the reader's price across it: closes on the ticket, lowest prices once it has ended. */
export function OrderLine({ points, limit, currency, what }: { points: Array<{ day: string; price: number }>; limit: number | null; currency: string; /** "Closing prices", "Each day's lowest price". */ what: string }) {
  if (points.length < 2) return null;
  const { marks, fits, y } = scaleOf(points.map(({ price }) => price), limit);
  const [first, last] = [points[0]!, points[points.length - 1]!];
  const x = (place: number) => (place / (points.length - 1)) * 100;
  const said = `${what} from ${dayInWords(first.day)} to ${dayInWords(last.day)}, ${priceWords(first.price, currency)} to ${priceWords(last.price, currency)}.${limit === null ? '' : ` Your price is ${priceWords(limit, currency)}.`}`;
  return (
    <div role="img" aria-label={said} data-order-line>
      <Frame height="h-[120px]" marks={marks} y={y} limit={fits ? limit : null} days={[dayAndMonth(first.day), dayAndMonth(last.day)]}>
        <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          <path d={`M${points.map(({ price }, place) => `${x(place).toFixed(2)} ${y(price).toFixed(2)}`).join(' L')}`} fill="none" className="stroke-series-1" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <span aria-hidden className="absolute left-full h-[12px] w-[12px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel bg-series-1" style={{ top: `${y(last.price).toFixed(2)}%` }} />
      </Frame>
      {limit !== null && !fits ? <p className="text-small font-semibold text-blue-info">Your price is below this picture.</p> : null}
    </div>
  );
}

/**
 * The last days as bars, lowest price to highest: hollow for a day that ended higher and filled for one that ended
 * lower, as every bar in Lyra is. The reader's price starts at the first day that could buy. `bought` is what it paid
 * on the last bar.
 */
export function OrderBars({ bars, limit, firstDay, bought }: { bars: OrderBar[]; limit: number; firstDay: string; bought?: number }) {
  const read = bars.filter((bar) => bar.range);
  if (read.length === 0) return null;
  const { marks, fits, y } = scaleOf(read.flatMap(({ range }) => [range!.high, range!.low]), limit);
  const slot = 100 / bars.length;
  const starts = bars.findIndex((bar) => bar.day >= firstDay);
  const said = [
    `${bars.length} ${bars.length === 1 ? 'day' : 'days'} of prices, a bar a day.`,
    ...bars.map(({ day, range, close }) => (range ? `${dayInWords(day)}: ${range.low.toFixed(2)} to ${range.high.toFixed(2)}, closed ${close.toFixed(2)}.` : `${dayInWords(day)}: no bar.`)),
    `Your price ${limit.toFixed(2)}.`,
  ].join(' ');
  return (
    <div role="img" aria-label={said} data-order-bars>
      <Frame height="h-[144px]" marks={marks} y={y} limit={fits ? limit : null} from={starts > 0 ? starts * slot : 0}
        foot={bars.map(({ day }, place) => {
          const [weekday, ...date] = dayInWords(day).split(' ');
          return (
            <span key={day} data-foot-day aria-hidden className="absolute top-full mt-[6px] -translate-x-1/2 whitespace-nowrap text-center text-small leading-[14px] text-ink-3" style={{ left: `${(place + 0.5) * slot}%` }}>
              {weekday}<br />{date.join(' ')}
            </span>
          );
        })}>
        {bars.map(({ day, range, close }, place) => {
          if (!range) return null;
          const way = close > range.open ? 'up' : close < range.open ? 'down' : 'flat';
          const [high, low] = [Math.max(range.open, close), Math.min(range.open, close)];
          const left = `${(place + 0.5) * slot}%`;
          return (
            <span key={day} aria-hidden data-bar={way}>
              <span className={`absolute w-[2px] -translate-x-1/2 ${{ up: 'bg-positive', down: 'bg-negative', flat: 'bg-ink-3' }[way]}`} style={{ left, top: `${y(range.high).toFixed(2)}%`, height: `${(y(range.low) - y(range.high)).toFixed(2)}%` }} />
              <span className={`absolute min-h-[3px] w-[20px] -translate-x-1/2 rounded-[2px] border-2 ${{ up: 'border-positive bg-panel', down: 'border-negative bg-negative', flat: 'border-ink-3 bg-panel' }[way]}`} style={{ left, top: `${y(high).toFixed(2)}%`, height: `${(y(low) - y(high)).toFixed(2)}%` }} />
            </span>
          );
        })}
        {bought === undefined || !fits ? null : (
          <span aria-hidden data-bought className="absolute z-10 flex -translate-y-1/2 translate-x-[6px] items-center gap-[4px] text-small font-semibold text-ink" style={{ right: `${slot / 2}%`, top: `${y(bought).toFixed(2)}%` }}>
            <span className="rounded-[4px] bg-panel px-[2px]">Bought</span>
            <span className="h-[12px] w-[12px] rounded-full border-2 border-panel bg-ink" />
          </span>
        )}
      </Frame>
      {fits ? null : <p className="text-small font-semibold text-blue-info">Your price is below this picture.</p>}
    </div>
  );
}

/** How long an order waits, as a bar filling from its first day to its last. `now` is left out on the ticket, where nothing has begun. */
export function WaitBar({ firstDay, endsOn, now, ended = false }: { firstDay: string; endsOn: string; now?: string; ended?: boolean }) {
  const span = Date.parse(endsOn) - Date.parse(firstDay);
  const begun = now !== undefined && now >= firstDay;
  const share = ended ? 100 : begun ? Math.min(100, Math.max(0, ((Date.parse(now) - Date.parse(firstDay)) / span) * 100)) : 0;
  const last = `${ended ? 'Ended' : 'Ends'} ${dayInWords(endsOn)}`;
  const dot = begun && !ended;
  return (
    <div role="img" data-wait-bar aria-label={`${ended ? 'Waited' : 'Waits'} from ${dayInWords(firstDay)} to ${dayInWords(endsOn)}.${dot ? ` Now ${dayInWords(now)}.` : ''}${ended ? ' It has ended.' : ''}`} className="text-small text-ink-2">
      {dot ? (
        // The words lean the way there is room, so they stay on a 320px screen at either end.
        <p aria-hidden className="mb-[8px] flex font-semibold text-ink">
          <span className="basis-0" style={{ flexGrow: share }} /><span className="shrink-0">Now {dayInWords(now)}</span><span className="basis-0" style={{ flexGrow: 100 - share }} />
        </p>
      ) : null}
      <div className="relative h-[12px] rounded-full bg-track">
        <span className="absolute inset-y-0 left-0 rounded-full bg-series-1" style={{ width: `${share.toFixed(2)}%` }} />
        {dot ? <span className="absolute top-1/2 h-[16px] w-[16px] -translate-y-1/2 rounded-full border-2 border-panel bg-ink" style={{ left: `calc((100% - 16px) * ${(share / 100).toFixed(4)})` }} /> : null}
      </div>
      <p aria-hidden className="mt-[8px] flex justify-between gap-[12px]"><span>{dayInWords(firstDay)}</span><span className="font-semibold text-ink">{last}</span></p>
    </div>
  );
}
