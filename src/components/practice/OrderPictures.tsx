/**
 * The pictures of a pretend order (practice-account-orders-v3.html): what each kind does, its prices against the days
 * before it, and how long it waits. The reader's own prices are the dashed lines, each named on the chart: a limit is
 * blue and a stop is red.
 */
import { Fragment, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { ICON } from '@/components/ScreenKit';
import { FootDays } from '@/components/ScreenKitCharts';
import { markWords, priceMarks, priceWords } from '@/components/tickers/candles';
import { dayInWords } from '@/lib/local-day';
import type { OrderBar } from '@/lib/trading/practice-orders';
import type { SellKind } from '@/lib/trading/waiting-orders';

/** "8 Mar". */
export const dayAndMonth = (day: string) => dayInWords(day).replace(/^\S+ /, '');

export type OrderKind = 'market' | 'limit';
export type SaleKind = 'market' | SellKind;
/** `lines`: what it does, a sentence each. */
const KINDS: Record<OrderKind, { name: string; lines: string[] }> = {
  market: { name: 'Market', lines: ['Buys now, at the latest price.'] },
  limit: { name: 'Limit', lines: ['Waits, then buys at your price or less.'] },
};
const SALES: Record<SaleKind, { name: string; lines: string[] }> = {
  market: { name: 'Market', lines: ['Sells now, at the latest price.'] },
  limit: { name: 'Limit', lines: ['Waits, then sells at your price or more.'] },
  stop: { name: 'Stop', lines: ['Sells after a fall to your stop.', 'It can sell lower.'] },
  stop_limit: { name: 'Stop-limit', lines: ['A stop that never sells below your limit.', 'It may not sell.'] },
};

/** The three ways to wait to sell, as drawn: up to the limit, down through the stop, and between a stop and its limit. */
function SalePicture({ kind }: { kind: SellKind }) {
  const dashed = { fill: 'none', strokeWidth: 1.5, strokeDasharray: '5 4' };
  const price = { fill: 'none', className: 'stroke-series-1', strokeWidth: 2.5 };
  const fill = { r: 6, className: 'fill-ink stroke-panel', strokeWidth: 2 };
  return (
    <svg aria-hidden width="108" height="72" viewBox="0 0 108 72" className="shrink-0" strokeLinejoin="round" strokeLinecap="round">
      {kind === 'limit' ? (
        <>
          <path d="M4 24H104" className="stroke-blue-info" {...dashed} />
          <path d="M4 58 24 51 44 61 66 42 86 24" {...price} />
          <circle cx="86" cy="24" {...fill} />
          <text x="4" y="15" className="fill-blue-info text-small font-semibold">Your price</text>
        </>
      ) : kind === 'stop' ? (
        <>
          <path d="M4 36H104" className="stroke-negative" {...dashed} />
          <path d="M4 14 24 21 44 12 66 30 86 56" {...price} />
          <circle cx="86" cy="56" {...fill} />
          <text x="4" y="53" className="fill-negative text-small font-semibold">Your stop</text>
        </>
      ) : (
        <>
          <rect x="4" y="30" width="100" height="22" className="fill-negative-tint" />
          <path d="M4 30H104" className="stroke-negative" {...dashed} />
          <path d="M4 52H104" className="stroke-blue-info" {...dashed} />
          <path d="M4 12 24 19 44 10 66 24 86 41" {...price} />
          <circle cx="86" cy="41" {...fill} />
          <text x="4" y="46" className="fill-negative text-small font-semibold">Stop</text>
          <text x="4" y="68" className="fill-blue-info text-small font-semibold">Limit</text>
        </>
      )}
    </svg>
  );
}

function KindPicture({ kind, opens }: { kind: OrderKind; opens?: boolean }) {
  const line = 'stroke-series-1';
  return (
    <svg aria-hidden width="108" height="72" viewBox="0 0 108 72" className="shrink-0" strokeLinejoin="round" strokeLinecap="round">
      {kind === 'market' ? (
        <>
          <path d="M4 50 24 42 44 52 66 36 86 38" fill="none" className={line} strokeWidth={2.5} />
          <circle cx="86" cy="38" r="6" className="fill-ink stroke-panel" strokeWidth={2} />
          <text x="86" y="22" textAnchor="middle" className="fill-ink-2 text-small">{opens ? 'Open' : 'Now'}</text>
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

type KindRowProps = { picked?: boolean; disabled?: boolean; onClick: () => void } & ({ kind: OrderKind; sale?: undefined; /** A market buy waits for the market to open. */ opens?: boolean } | { kind: SaleKind; sale: true; opens?: undefined });

/** One kind of order: its picture, its name and what it does. `picked` is the one in use, which a press changes. */
export function KindRow({ picked = false, disabled, onClick, ...row }: KindRowProps) {
  const { name, lines } = row.sale ? SALES[row.kind] : row.opens && row.kind === 'market' ? { name: 'Market', lines: ['Buys when the market next opens.'] } : KINDS[row.kind];
  const Mark = picked ? ChevronDown : ChevronRight;
  return (
    <li className="border-b border-line last:border-b-0">
      <button type="button" onClick={onClick} disabled={disabled} aria-label={picked ? [`${name}.`, ...lines, 'Change the kind of order'].join(' ') : undefined} data-fact-row className="flex min-h-[88px] w-full items-center gap-3 py-2 text-left transition hover:bg-panel">
        {row.kind === 'market' || !row.sale ? <KindPicture kind={row.kind as OrderKind} opens={row.opens} /> : <SalePicture kind={row.kind} />}
        <span data-row-words className="min-w-0 flex-1">
          <span className="block text-[16px] font-semibold leading-6 text-ink">{name}</span>
          {lines.map((line) => <span key={line} className="block text-sub text-ink-2">{line}</span>)}
        </span>
        <Mark aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
      </button>
    </li>
  );
}

/** One of the reader's own prices, dashed across a chart. */
export interface OwnLine {
  price: number;
  /** "Your stop". */
  name: string;
  /** A price they are waiting for is blue, one they fear is red, and what they paid is plain. */
  tone: 'blue' | 'red' | 'plain';
}
export const yourPrice = (price: number): OwnLine => ({ price, name: 'Your price', tone: 'blue' });
export const yourStop = (price: number): OwnLine => ({ price, name: 'Your stop', tone: 'red' });
export const yourLimit = (price: number): OwnLine => ({ price, name: 'Your limit', tone: 'blue' });
export const youPaid = (price: number): OwnLine => ({ price, name: 'You paid', tone: 'plain' });

const OWN: Record<OwnLine['tone'], { line: string; words: string }> = {
  blue: { line: 'border-blue-info', words: 'text-blue-info' },
  red: { line: 'border-negative', words: 'text-negative' },
  plain: { line: 'border-ink-2', words: 'text-ink-2' },
};

/** Where the gridlines go for these prices with the reader's own among them, and which of those fit, highest first. */
function scaleOf(prices: number[], own: readonly OwnLine[]) {
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  // A price typed far from the days would press them all into one flat line, so it is said in words in place of that.
  const far = Math.max(high - low, low * 0.02) * 1.5;
  const lines = own.filter(({ price }) => low - price <= far && price - high <= far).sort((a, b) => b.price - a.price);
  const under = Math.min(low, ...lines.map(({ price }) => price));
  const over = Math.max(high, ...lines.map(({ price }) => price));
  // Two names, one over its line and one under: the lower one needs room above the days along the foot.
  const marks = priceMarks(lines.length > 1 ? Math.min(under, lines[lines.length - 1]!.price - (over - under) * 0.2) : under, over);
  const top = marks[0]!;
  const bottom = marks[marks.length - 1]!;
  const missing = own.filter((line) => line.tone !== 'plain' && !lines.includes(line)).map(({ name, price }) => `${name} is ${price < low ? 'below' : 'above'} this picture.`);
  return { marks, lines, missing, y: (price: number) => ((top - price) / (top - bottom || 1)) * 100 };
}

/** The reader's prices no chart can hold, said in words. */
const OffPicture = ({ missing }: { missing: string[] }) => missing.map((words) => <p key={words} className="text-small font-semibold text-ink-2">{words}</p>);

/**
 * The frame every chart of an order shares: round prices down the right, days along the foot, and the reader's prices
 * dashed across from `from` percent along. The words for one sit under its line, or over it at the foot of the chart.
 * With two, the higher one's sit over its line. `between` tints the prices from a stop down to its limit.
 */
function Frame({ height, marks, y, lines, between = false, from = 0, days, children, foot }: {
  height: string; marks: number[]; y: (price: number) => number; lines: readonly OwnLine[]; between?: boolean; from?: number; days?: string[]; children: ReactNode; foot?: ReactNode;
}) {
  const [stop, limit] = [lines.find(({ tone }) => tone === 'red'), lines.find(({ tone }) => tone === 'blue')];
  // The higher of two names stands over its line, so a line near the top needs room above the chart for it.
  const room = lines.length > 1 && y(lines[0]!.price) < 20;
  return (
    <div data-name-room={room || undefined} className={`${room ? 'pt-[22px]' : ''} ${foot ? 'pb-[40px]' : 'pb-[24px]'} pr-[48px]`}>
      <div className={`relative ${height}`}>
        <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          {marks.map((mark) => <line key={mark} x1="0" x2="100" y1={y(mark).toFixed(2)} y2={y(mark).toFixed(2)} className="stroke-line" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
        </svg>
        {between && stop && limit ? <span aria-hidden data-between className="absolute right-0 bg-negative-tint" style={{ top: `${y(stop.price).toFixed(2)}%`, left: `${from}%`, height: `${(y(limit.price) - y(stop.price)).toFixed(2)}%` }} /> : null}
        {children}
        {lines.map(({ price, name, tone }, place) => {
          const at = y(price);
          const over = lines.length > 1 ? place < lines.length - 1 : at > 80;
          return (
            <Fragment key={name}>
              <span aria-hidden data-your-price={name} className={`absolute right-0 border-t-[1.5px] border-dashed ${OWN[tone].line}`} style={{ top: `${at.toFixed(2)}%`, left: `${from}%` }} />
              <span aria-hidden className={`absolute whitespace-nowrap rounded-[4px] bg-panel px-[2px] text-small font-semibold ${OWN[tone].words} ${over ? '-translate-y-[calc(100%+3px)]' : 'translate-y-[4px]'}`} style={{ top: `${at.toFixed(2)}%`, left: `${from}%` }}>{name}</span>
            </Fragment>
          );
        })}
        {marks.map((mark) => <span key={mark} aria-hidden className="absolute left-full -translate-y-1/2 whitespace-nowrap pl-[10px] text-small tabular-nums text-ink-3" style={{ top: `${y(mark).toFixed(2)}%` }}>{markWords(mark, marks)}</span>)}
        {days ? <FootDays days={days} /> : null}
        {foot}
      </div>
    </div>
  );
}

const saidOf = (own: readonly OwnLine[], currency: string) => own.map(({ name, price }) => (name === 'You paid' ? ` You paid ${priceWords(price, currency)}.` : ` ${name} is ${priceWords(price, currency)}.`)).join('');

/** A figure for each day as a line, with the reader's prices across it: closes on the ticket, lowest or highest prices once it has ended. */
export function OrderLine({ points, own, between, currency, what }: { points: Array<{ day: string; price: number }>; own: readonly OwnLine[]; /** Tint a stop down to its limit. */ between?: boolean; currency: string; /** "Closing prices", "Each day's lowest price". */ what: string }) {
  if (points.length < 2) return null;
  const { marks, lines, missing, y } = scaleOf(points.map(({ price }) => price), own);
  const [first, last] = [points[0]!, points[points.length - 1]!];
  const x = (place: number) => (place / (points.length - 1)) * 100;
  const said = `${what} from ${dayInWords(first.day)} to ${dayInWords(last.day)}, ${priceWords(first.price, currency)} to ${priceWords(last.price, currency)}.${saidOf(own, currency)}`;
  return (
    <div role="img" aria-label={said} data-order-line>
      <Frame height={between ? 'h-[140px]' : 'h-[120px]'} marks={marks} y={y} lines={lines} between={between} days={[dayAndMonth(first.day), dayAndMonth(last.day)]}>
        <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          <path d={`M${points.map(({ price }, place) => `${x(place).toFixed(2)} ${y(price).toFixed(2)}`).join(' L')}`} fill="none" className="stroke-series-1" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <span aria-hidden className="absolute left-full h-[12px] w-[12px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel bg-series-1" style={{ top: `${y(last.price).toFixed(2)}%` }} />
      </Frame>
      <OffPicture missing={missing} />
    </div>
  );
}

/**
 * The last days as bars, lowest price to highest: hollow for a day that ended higher and filled for one that ended
 * lower, as every bar in Lyra is. The reader's prices start at the first day that could trade. `traded` is what the
 * order bought or sold at on the last bar. `gap` tints the jump from the close before it down to its open, and `jump` the one up to it.
 */
export function OrderBars({ bars, own, between, firstDay, traded, gap = false, jump: up = false }: { bars: OrderBar[]; own: readonly OwnLine[]; between?: boolean; firstDay: string; traded?: { price: number; word: 'Bought' | 'Sold' | 'Closed' }; gap?: boolean; jump?: boolean }) {
  const read = bars.filter((bar) => bar.range);
  if (read.length === 0) return null;
  const { marks, lines, missing, y } = scaleOf(read.flatMap(({ range }) => [range!.high, range!.low]), own);
  const [before, last] = bars.slice(-2);
  const open = before && last?.range ? last.range.open : null;
  const jump = open === null || !before ? null : gap && open < before.close ? { top: y(before.close), foot: y(open), word: 'Gap' } : up && open > before.close ? { top: y(open), foot: y(before.close), word: 'Jump' } : null;
  const slot = 100 / bars.length;
  const starts = bars.findIndex((bar) => bar.day >= firstDay);
  const said = [
    `${bars.length} ${bars.length === 1 ? 'day' : 'days'} of prices, a bar a day.`,
    ...bars.map(({ day, range, close }) => (range ? `${dayInWords(day)}: ${range.low.toFixed(2)} to ${range.high.toFixed(2)}, closed ${close.toFixed(2)}.` : `${dayInWords(day)}: no bar.`)),
    // A line that has its price in its name says it once.
    ...own.map(({ name, price }) => (/\d$/.test(name) ? `${name}.` : `${name} ${price.toFixed(2)}.`)),
    ...(jump ? [`A ${jump.word.toLowerCase()} from ${before!.close.toFixed(2)} to ${last!.range!.open.toFixed(2)}.`] : []),
  ].join(' ');
  return (
    <div role="img" aria-label={said} data-order-bars>
      <Frame height="h-[144px]" marks={marks} y={y} lines={lines} between={between} from={starts > 0 ? starts * slot : 0}
        foot={bars.map(({ day }, place) => {
          const [weekday, ...date] = dayInWords(day).split(' ');
          return (
            <span key={day} data-foot-day aria-hidden className="absolute top-full mt-[6px] -translate-x-1/2 whitespace-nowrap text-center text-small leading-[14px] text-ink-3" style={{ left: `${(place + 0.5) * slot}%` }}>
              {weekday}<br />{date.join(' ')}
            </span>
          );
        })}>
        {jump ? (
          <span aria-hidden data-gap={jump.word} className={`absolute right-0 flex rounded-[3px] bg-negative-tint pl-[6px] text-small font-semibold text-ink ${jump.word === 'Jump' ? 'items-end' : 'items-center'}`} style={{ left: `${100 - slot * 1.25}%`, top: `${jump.top.toFixed(2)}%`, height: `${(jump.foot - jump.top).toFixed(2)}%` }}>
            {/* A gap too thin for its word is still tinted. */}
            {jump.foot - jump.top > (jump.word === 'Jump' ? 26 : 14) ? jump.word : null}
          </span>
        ) : null}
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
        {!traded || (traded.word === 'Bought' && lines.length === 0) ? null : (
          <span aria-hidden data-bought={traded.word} className="absolute z-10 flex -translate-y-1/2 translate-x-[6px] items-center gap-[4px] text-small font-semibold text-ink" style={{ right: `${slot / 2}%`, top: `${y(traded.price).toFixed(2)}%` }}>
            <span className="rounded-[4px] bg-panel px-[2px]">{traded.word}</span>
            <span className="h-[12px] w-[12px] rounded-full border-2 border-panel bg-ink" />
          </span>
        )}
      </Frame>
      <OffPicture missing={missing} />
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
        <span className={`absolute inset-y-0 left-0 rounded-full ${ended ? 'bg-ink-3' : 'bg-series-1'}`} style={{ width: `${share.toFixed(2)}%` }} />
        {dot ? <span className="absolute top-1/2 h-[16px] w-[16px] -translate-y-1/2 rounded-full border-2 border-panel bg-ink" style={{ left: `calc((100% - 16px) * ${(share / 100).toFixed(4)})` }} /> : null}
      </div>
      <p aria-hidden className="mt-[8px] flex justify-between gap-[12px]"><span>{dayInWords(firstDay)}</span><span className="font-semibold text-ink">{last}</span></p>
    </div>
  );
}
