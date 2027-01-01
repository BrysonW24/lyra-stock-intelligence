/**
 * The words of the fair-value estimate, for its card on the stock page and the page behind it
 * (mockups/stock-fair-value-marks-v3.html). It says below, inside or above a range and nothing stronger: no score, no
 * verdict and no price to aim for. Every sentence here is one line on screen.
 */
import { noYear, writtenDay } from '@/lib/local-day';
import { moneyNamed, wholeMoneyNamed } from '@/lib/money-named';
import { ASSUMPTIONS, RATIOS, type FairValue, type Line, type NoRange, type Place, type Ratio, type Shown } from '@/lib/fair-value/estimate';
import type { FairValueView } from '@/lib/fair-value/stored';

export const TITLE = 'Fair-value estimate';
export const NOT_ENOUGH = 'Not enough to say.';
export const ADVICE = ['An estimate, not advice.', 'A price below a range is not a reason to buy.'] as const;
export const MEASURE: Record<Ratio, string> = { sales: 'Sales', profit: 'Profit', freeCash: 'Free cash' };

/** A view whose company has an estimate. */
export type ShownView = FairValueView & { value: FairValue & Shown };
export const isShown = (view: FairValueView): view is ShownView => view.value.state === 'shown';

/** Whole US dollars unless a share is under US$20 or rounding would hide a comparison. */
export const sharePrice = (value: number, today: number, cents = false): string => (today < 20 || cents ? moneyNamed(value, 'USD') : wholeMoneyNamed(value, 'USD'));

/** Keep extra digits only when rounding would make distinct prices look equal. */
export function priceFormatter(lines: Line[], price: number): (amount: number) => string {
  const pairs: [number, number][] = [];
  for (const line of lines) {
    if (line.state === 'range') pairs.push([price, line.low], [price, line.high], [line.low, line.high]);
  }
  const cents = price < 20 || pairs.some(([a, b]) => a !== b && Math.round(a) === Math.round(b));
  if (cents && pairs.some(([a, b]) => a !== b && moneyNamed(a, 'USD') === moneyNamed(b, 'USD'))) {
    const fine = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 });
    const quote = fine.format(price);
    return (amount) => {
      const label = fine.format(amount);
      // Do not print spurious digits for floating-point differences smaller than four places.
      if (amount !== price && label === quote) return `${amount > price ? '>' : '<'}US${quote}`;
      return `US${label}`;
    };
  }
  return (amount) => sharePrice(amount, price, cents);
}

/** The same date and precision on the card, the chart, the workings and their spoken labels. */
export function priceLabels({ value, today, closed }: ShownView) {
  const price = value.price!;
  const date = value.priceDate;
  const day = date === today ? 'Today' : date ? noYear(date) : 'Price';
  const subject = date === today ? "Today's price" : date ? `${closed ? 'Close' : 'Price'} on ${day}` : 'Price';
  const format = priceFormatter([...Object.values(value.ownPast), ...Object.values(value.similar), value.cashFlow], price);
  const range = (line: Line) => line.state === 'range' ? `${format(line.low)} to ${format(line.high)}` : 'No range';
  return { day, subject, format, range, quote: format(price) };
}

export interface RangeRow {
  /** "Sales". Empty for the one range of its cash flow. */
  name: string;
  line: Line;
}
export interface RangeGroup {
  key: 'past' | 'similar' | 'flow';
  title: string;
  rows: RangeRow[];
}

const PAST = 'Its past five years';
const FLOW = 'Its cash flow';
const SIMILAR = 'Similar companies';

export function groupsOf({ value }: ShownView): Record<RangeGroup['key'], RangeGroup> {
  const three = (lines: Record<Ratio, Line>) => RATIOS.map((ratio) => ({ name: MEASURE[ratio], line: lines[ratio] }));
  const some = RATIOS.some((ratio) => value.similar[ratio].state === 'range');
  return {
    past: { key: 'past', title: PAST, rows: three(value.ownPast) },
    similar: { key: 'similar', title: some ? `${value.peers.found} similar companies` : SIMILAR, rows: three(value.similar) },
    flow: { key: 'flow', title: FLOW, rows: [{ name: '', line: value.cashFlow }] },
  };
}

export const hasRange = (group: RangeGroup): boolean => group.rows.some((row) => row.line.state === 'range');

/** "Today's price, US$148, is below 3 ranges and inside 3." */
export function countWords(count: Record<Place, number>, price: string, subject = "Today's price"): string {
  const said = (['below', 'inside', 'above'] as const).filter((place) => count[place] > 0);
  const total = count.below + count.inside + count.above;
  const [first] = said;
  if (!first) return `${subject}, ${price}, has no range beside it.`;
  if (said.length === 1) return `${subject}, ${price}, is ${first} ${total === 1 ? 'the one range' : total === 2 ? 'both ranges' : `all ${total} ranges`}.`;
  const parts = said.map((place) => (place === first ? `${place} ${count[place]} ${count[place] === 1 ? 'range' : 'ranges'}` : `${place} ${count[place]}`));
  return `${subject}, ${price}, is ${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}.`;
}

/** Why a range is missing: what it is about, and the reason. `whole` is a reason for a whole group. */
interface Why {
  about: string | null;
  whole?: true;
  words: string;
}
const NOT_KEPT = 'Lyra has not kept those figures yet';

const PAST_FEW: Record<Ratio, string> = { sales: 'too few years to compare', profit: 'too few years with a profit', freeCash: 'too few years with cash left over' };
const PEERS_FEW: Record<Ratio, string> = { sales: 'have sales to compare', profit: 'made a profit', freeCash: 'have cash left over' };

function whyLine(ratio: Ratio, reason: NoRange, group: 'past' | 'similar', peersUnread: number): Why {
  // While some are not read yet, it speaks only for those that are.
  if (reason === 'few_peers') return { about: null, words: `${peersUnread > 0 ? 'Too few of the similar companies read so far' : 'Too few similar companies'} ${PEERS_FEW[ratio]}` };
  if (reason === 'discontinued_operations') return { about: MEASURE[ratio], words: 'too few comparable years since the reported change in the business' };
  if (reason === 'few_usable_years') return { about: MEASURE[ratio], words: PAST_FEW[ratio] };
  if (reason === 'not_positive') return { about: MEASURE[ratio], words: ratio === 'freeCash' ? 'it had none left over last year' : 'it had none last year' };
  if (reason === 'not_believable') return { about: `${MEASURE[ratio]}, ${group === 'past' ? 'its past five years' : 'similar companies'}`, words: 'the range came out too far off to trust' };
  return { about: MEASURE[ratio], words: 'not in its yearly report' };
}

/** Companies not read yet could still make up the three a range needs. */
const mayHaveEnough = ({ value, peersUnread }: FairValueView) => value.peers.found + peersUnread >= ASSUMPTIONS.minPeers;

function whysOf(view: ShownView, key: RangeGroup['key']): Why[] {
  const { value, pastKept, industryRead } = view;
  if (view.splitHistoryRead === false && key !== 'similar') {
    return [{ about: key === 'past' ? PAST : FLOW, whole: true, words: 'share split history is unavailable for these years' }];
  }
  if (key === 'flow') {
    if (value.cashFlow.state === 'range') return [];
    const { reason } = value.cashFlow;
    const words =
      reason === 'little_history' ? (pastKept ? 'too few yearly reports' : NOT_KEPT)
      : reason === 'discontinued_operations' ? 'one of the years includes discontinued operations'
      : reason === 'not_positive' ? 'no cash left over, on average, after pay given in shares'
      : reason === 'not_believable' ? 'the range came out too far off to trust'
      : 'a figure it needs is not in its yearly report';
    return [{ about: FLOW, whole: true, words }];
  }
  if (key === 'past' && view.pastPricesRead === false) return [{ about: PAST, whole: true, words: 'historical closing prices are unavailable' }];
  const lines = key === 'past' ? value.ownPast : value.similar;
  const none = RATIOS.flatMap((ratio) => {
    const line = lines[ratio];
    return line.state === 'none' ? [{ ratio, reason: line.reason }] : [];
  });
  const shared = none.length === RATIOS.length && none.every(({ reason }) => reason === none[0]!.reason) ? none[0]!.reason : null;
  if (shared === 'discontinued_operations') return [{ about: PAST, whole: true, words: 'too few comparable years since the reported change in the business' }];
  if (shared === 'little_history') return [{ about: PAST, whole: true, words: pastKept ? 'too few yearly reports' : NOT_KEPT }];
  if (shared === 'few_peers' && value.peers.found < ASSUMPTIONS.minPeers) return [{ about: SIMILAR, whole: true, words: mayHaveEnough(view) ? 'Lyra has not read enough of them yet' : 'fewer than three to compare' }];
  if (shared === 'no_industry') return [{ about: SIMILAR, whole: true, words: industryRead ? 'the SEC names no line of business for it' : 'Lyra has not read its line of business yet' }];
  return none.map(({ ratio, reason }) => whyLine(ratio, reason, key, view.peersUnread));
}

const sentence = (words: string) => `${words[0]!.toUpperCase()}${words.slice(1)}.`;
const withAbout = ({ about, words }: Why) => (about ? `${about}: ${words}.` : sentence(words));

/** Why one group's ranges are missing, for the card that is already named after the group. */
export const missingFrom = (view: ShownView, key: RangeGroup['key']): string[] => whysOf(view, key).map((why) => (why.whole ? sentence(why.words) : withAbout(why)));

/** Every missing range and its reason, for the stock page's card. Two groups missing for the same want of figures share a sentence. */
export function missingWords(view: ShownView): string[] {
  const [past, similar, flow] = (['past', 'similar', 'flow'] as const).map((key) => whysOf(view, key)) as [Why[], Why[], Why[]];
  const both = past[0]?.words === NOT_KEPT && flow[0]?.words === NOT_KEPT;
  const said: Why[] = both ? [{ about: `${PAST} and its cash flow`, words: NOT_KEPT }, ...similar] : [...past, ...similar, ...flow];
  return [...new Set(said.map(withAbout))];
}

/** Why there is no estimate, a sentence to a line. Null when there is at least one range to draw. */
export function noEstimateWords(view: FairValueView): string[] | null {
  if (isShown(view)) {
    const { count } = view.value;
    if (count.below + count.inside + count.above > 0) return null;
    const all = (lines: Record<Ratio, Line>, why: NoRange) => Object.values(lines).every((line) => line.state === 'none' && line.reason === why);
    if (view.pastKept && !mayHaveEnough(view) && all(view.value.ownPast, 'little_history') && all(view.value.similar, 'few_peers')) return ['It has too few years of accounts, and too few similar companies to compare.'];
    return missingWords(view);
  }
  switch (view.value.state === 'none' ? view.value.reason : null) {
    case 'australian':
      return ['Fair value covers US shares only.', 'Lyra has no free source for ASX company accounts.'];
    case 'not_us':
      return ['Fair value covers US shares only.'];
    case 'financial':
      return ['Cash and debt mean something different for banks, insurers and property trusts.'];
    case 'stale':
      return ['Its last yearly accounts are more than 18 months old.'];
    case 'foreign_report':
      return ['It does not file the US yearly report these sums need.'];
    case 'no_price':
      return ['Lyra has no price history for it.'];
    case 'share_count':
      return ['Lyra cannot be sure of its number of shares.'];
    case 'loss':
      return ['This company lost money last year, and these sums need a profit.'];
    case 'discontinued_operations':
      return ['The latest annual filing includes discontinued operations.', 'An estimate needs accounts comparable with the business that trades today.'];
    case 'no_free_cash':
      // With one year kept, three years on average is not something Lyra knows.
      return [view.pastKept ? 'It has not had cash left over in the last three years, on average.' : 'It had no cash left over last year.'];
    default:
      return [view.accountsRead ? 'Lyra has no recent yearly accounts for this company.' : 'Lyra has not read its yearly accounts yet.'];
  }
}

/** "Worked out 24 Dec 2026 from the annual report filed 30 Oct 2026 and the close of 23 Dec." */
export function workedOutWords({ today, value, closed }: FairValueView): string {
  return `Worked out ${writtenDay(today)} from the annual report filed ${writtenDay(value.filed ?? '')} and the ${closed ? 'close' : 'price'} of ${noYear(value.priceDate ?? '')}.`;
}

/** What a screen reader hears of the picture: every range, or that there is none. */
export function pictureLabel(view: ShownView): string {
  const { subject, quote, range } = priceLabels(view);
  const groups = Object.values(groupsOf(view));
  const said = groups.flatMap((group) =>
    hasRange(group)
      ? group.rows.map((row) => `${group.title}${row.name ? ` on ${row.name.toLowerCase()}` : ''}, ${row.line.state === 'range' ? range(row.line) : 'no range'}`)
      : [`${group.title}, no range`],
  );
  return `${subject} ${quote} against: ${said.join('; ')}.`;
}

/** "100m": a number of shares, to the million. */
export function sharesWords(count: number): string {
  if (count >= 999.5e6) return `${(count / 1e9).toFixed(1)}bn`;
  if (count >= 9.95e6) return `${(count / 1e6).toFixed(0)}m`;
  if (count >= 999.5e3) return `${(count / 1e6).toFixed(1)}m`;
  return Math.round(count).toLocaleString('en-US');
}

/** "Up 15% a year over three years". */
export function growthWords(growth: number): string {
  const percent = Math.round(Math.abs(growth) * 100);
  return percent === 0 ? 'Level over three years' : `${growth > 0 ? 'Up' : 'Down'} ${percent}% a year over three years`;
}

const SMALL = ['no', 'one', 'two', 'three', 'four', 'five'];

/** What the table of similar companies compares: sales and profit, and free cash when that has a range. */
export const comparedOn = ({ value }: FairValueView): readonly Ratio[] => RATIOS.filter((ratio) => ratio !== 'freeCash' || (value.state === 'shown' && value.similar.freeCash.state === 'range'));

/** Under the similar companies: who is named, how many the ranges use, and the days of the prices. */
export function companiesFoot(view: FairValueView): string[] {
  const { value } = view;
  const { peers } = value;
  const named = peers.named.length;
  const used = RATIOS.flatMap((ratio) => {
    if (value.state !== 'shown' || value.similar[ratio].state !== 'range') return [];
    const middle = peers.middle[ratio];
    return middle ? [`${middle.peers} on ${MEASURE[ratio].toLowerCase()}`] : [];
  });
  const compared = comparedOn(view);
  const days = view.peerPrices;
  const years = view.peerYears;
  return [
    peers.found > named ? `The ${SMALL[named] ?? named} nearest in size.` : `All ${SMALL[named] ?? named} Lyra can compare.`,
    ...(used.length ? [`Ranges use ${used.join(', ')}.`] : []),
    ...([peers.own, ...peers.named].some((peer) => peer && compared.some((ratio) => peer.priceTo[ratio] === null)) ? ['A dash means there was none to compare.'] : []),
    ...(days ? [`${days.closed ? 'Closes' : 'Prices'}, ${days.from === days.to ? writtenDay(days.to) : `${noYear(days.from)} to ${writtenDay(days.to)}`}.`] : []),
    ...(years ? [`Years ending ${years.from === years.to ? writtenDay(years.to) : `${writtenDay(years.from)} to ${writtenDay(years.to)}`}.`, 'Each ratio uses US dollars and the latest quarterly average diluted share count.'] : []),
  ];
}

const percent = (share: number) => `${Number((share * 100).toFixed(1))}%`;
/** The cash-flow assumptions, printed from the sums' own numbers so the page can never say one thing and the sum use another. */
export const CASES: ReadonlyArray<{ name: string; poor: string; good: string }> = [
  { name: 'Growth to start with', poor: `Half its own three-year sales growth, ${percent(ASSUMPTIONS.low.growthCap)} a year at most`, good: `Its own three-year sales growth, ${percent(ASSUMPTIONS.high.growthCap)} a year at most` },
  { name: 'Growth after ten years', poor: `${percent(ASSUMPTIONS.longRunGrowth)} a year`, good: `${percent(ASSUMPTIONS.longRunGrowth)} a year` },
  { name: 'Yearly return asked for', poor: percent(ASSUMPTIONS.low.discount), good: percent(ASSUMPTIONS.high.discount) },
];
export const SHRINKING = `If sales have been shrinking, the poor case takes the whole fall, up to ${percent(-ASSUMPTIONS.low.worstFall)} a year, and the good case takes half of it.`;
