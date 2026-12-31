import { priceWords, type CandleView } from '@/components/tickers/candles';
import { daysAround, unitOf, type DotStory } from '@/components/tickers/dot-story';
import { finished, type Closes, type DoingView } from '@/components/tickers/how-it-is-doing';
import { placeIn, TOO_CLOSE } from '@/components/tickers/numbered-dots';
import { formatSessionDay } from '@/lib/format';
import type { CorporateActions } from '@/lib/market/corporate-actions';

/**
 * Splits and dividends on the stock page's chart (mockups/company-page-dots-v3.html, frames 1, 3, 4, 8 and 9). Pure.
 *
 * - A split is an upright line on the day it took effect. A dividend is a coin on its own row under the chart, on its
 *   ex-dividend day: four a year among the numbered dots would crowd them. Neither has a number.
 * - Marks too close to press one without the other become one, on the newest one's day, and its panel lists the rest.
 * - A day with no close has no mark, and nothing is drawn for a dividend still ahead.
 * - The closes are already adjusted for splits, so the panel works back what a share traded at. It never says a price
 *   moved because of either.
 */
export interface MarkSpot {
  /** The marks under it, newest first, by their story. */
  ids: string[];
  /** Percent across the plot: where it is pressed, and each day in it. */
  left: number;
  lefts: number[];
  /** "4-for-1 split", drawn on a split's tag. */
  words: string;
  /** "Dividend, US$0.65, 21 December". */
  says: string;
}

export interface MarksOn {
  splits: MarkSpot[];
  dividends: MarkSpot[];
}

interface Told {
  id: string;
  title: string;
  when: string;
  foot: string[];
}
export interface SplitStory extends Told {
  kind: 'split';
  /** "1 share" and "became 4", with how many squares to draw for each. No squares for a count too large or uneven to draw. */
  before: { words: string; squares: number };
  after: { words: string; squares: number };
  /** The close the day before, as it traded and as it is on this chart. Empty when it cannot be worked back. */
  rows: Array<{ name: string; second: string; value: string }>;
}
export interface DividendStory extends Told, Pick<DotStory, 'unit' | 'days'> {
  kind: 'dividend';
  /** "4, adding to US$2.45 a share". */
  total: string;
}
export type MarkStory = SplitStory | DividendStory;

export interface ShareMarks {
  /** One for each span of the line, and one for each of the candles, in the order those come. */
  line: MarksOn[];
  bars: MarksOn[];
  stories: Record<string, MarkStory>;
  /** Said under the chart when there is nothing to mark. */
  none: string | null;
  /** What did not load, one sentence each. The prices are never in it. */
  unread: string[];
}

const NOTHING: MarksOn = { splits: [], dividends: [] };
/**
 * A split's tag is about 100px wide on a line of 206px, and slides left by its own place so it stays on the line. Two
 * then share only what the line has over one tag, so they are clear of each other at 100 / (206 - 100) of it and no less.
 */
const TAG_TOO_CLOSE = 0.95;

const longDay = (day: string) => new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
const count = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 4 });

/** "US$0.65", as finely as it was declared. The bare figure when the currency is not known. */
function amountWords(amount: number, currency: string | null): string {
  const unit = unitOf(currency);
  return `${unit === 'Close' ? '' : unit}${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
}

/** "4-for-1" as its two counts of shares: four after, one before. */
function countsOf({ label, factor }: CorporateActions['splits'][number]): { after: number; before: number } {
  const found = /^(\d+(?:\.\d+)?)-for-(\d+(?:\.\d+)?)$/.exec(label);
  return found ? { after: Number(found[1]), before: Number(found[2]) } : { after: factor, before: 1 };
}

function splitStory(split: CorporateActions['splits'][number], id: string, all: CorporateActions['splits'], { dates, closes }: { dates: string[]; closes: number[] }, currency: string | null): SplitStory {
  const { after, before } = countsOf(split);
  const even = Number.isInteger(after) && Number.isInteger(before) && (after === 1 || before === 1 || (after <= 20 && before <= 20));
  const drawn = even && after <= 10 && before <= 10;
  const last = dates[dates.length - 1] ?? '';
  // Every split from this one on is in the closes, so all of them are taken back out. One the closes may not hold yet leaves the rows out.
  const since = all.filter(({ date }) => date >= split.date);
  const place = dates.filter((day) => day < split.date).length - 1;
  const factor = since.reduce((product, one) => product * one.factor, 1);
  const known = place >= 0 && since.every(({ date }) => date <= last);
  const more = after > before;
  return {
    id,
    kind: 'split',
    title: `${split.label} split`,
    when: `Took effect ${formatSessionDay(split.date)}`,
    before: { words: `${count(before)} ${before === 1 ? 'share' : 'shares'}`, squares: drawn ? before : 0 },
    after: { words: `became ${count(after)}`, squares: drawn ? after : 0 },
    rows: known
      ? [
          { name: 'Close the day before', second: 'As it traded then', value: priceWords(closes[place]! * factor, currency ?? 'unknown') },
          { name: 'On this chart', second: since.length > 1 ? 'Adjusted for this split and later ones' : factor >= 1 ? `Divided by ${count(factor)}` : `Multiplied by ${count(1 / factor)}`, value: priceWords(closes[place]!, currency ?? 'unknown') },
        ]
      : [],
    foot: even
      ? [`The same total value, in ${more ? 'more' : 'fewer'} pieces.`, `That is why the line has no ${more ? 'cliff' : 'jump'} here.`]
      : ['The closes here are adjusted for it.', 'An uneven split can mean the company handed part of itself to its shareholders.'],
  };
}

/**
 * Whose shares a dividend's amounts are in, once a split came after it. The splits are read as the page is, but stored
 * amounts are only restated when the nightly job next reads them: before the split's day they are not, on it they may not be.
 */
function restated(later: CorporateActions['splits'], { source, readAt }: CorporateActions): string[] {
  if (later.length === 0) return [];
  const readOn = readAt.slice(0, 10);
  const ahead = source === 'stored' ? later.find(({ date }) => date >= readOn) : undefined;
  if (!ahead) return ["The amount is in today's shares, after the later split."];
  return [`The amounts ${readOn < ahead.date ? 'are' : 'may be'} for a share from before the ${ahead.label} split on ${formatSessionDay(ahead.date)}.`];
}

/** Marks on one span, oldest first, those too close to press apart joined under the newest. */
function joined(placed: Array<{ id: string; left: number }>, tooClose: number, wordsOf: (ids: string[]) => Pick<MarkSpot, 'words' | 'says'>): MarkSpot[] {
  const groups: Array<{ ids: string[]; lefts: number[] }> = [];
  for (const { id, left } of [...placed].sort((a, b) => b.left - a.left)) {
    const newer = groups[groups.length - 1];
    if (newer && newer.lefts[0]! - left < tooClose * 100) {
      newer.ids.push(id);
      newer.lefts.push(left);
    } else groups.push({ ids: [id], lefts: [left] });
  }
  return groups.reverse().map(({ ids, lefts }) => ({ ids, left: lefts[0]!, lefts, ...wordsOf(ids) }));
}

/**
 * `read` is null when neither came back. `currency` is the closes' own. `lines` and `bars` are the spans the card offers.
 */
export function shareMarks(read: CorporateActions | null, own: Closes, currency: string | null, symbol: string, lines: readonly DoingView[], bars: readonly CandleView[]): ShareMarks {
  const nowhere = { line: lines.map(() => NOTHING), bars: bars.map(() => NOTHING), stories: {}, none: null };
  if (!read) return { ...nowhere, unread: ['Splits and dividends did not load.', 'The prices are complete.'] };
  const kept = finished(own);
  const through = kept.dates[kept.dates.length - 1];
  if (!through) return { ...nowhere, unread: [] };
  const from = `${Number(through.slice(0, 4)) - 1}${through.slice(4)}`;
  const inYear = (day: string) => day > from && day <= through;
  const splits = read.splitsKnown === false ? [] : read.splits.filter(({ date }) => inYear(date));
  const dividends = read.dividends.filter(({ exDate }) => inYear(exDate));

  const paid = amountWords(Number(dividends.reduce((sum, { amount }) => sum + amount, 0).toFixed(4)), read.currency);
  const total = dividends.length === 1 ? `1, of ${paid} a share` : `${dividends.length}, adding to ${paid} a share`;
  const splitMarks = splits.map((split, at) => ({ day: split.date, short: `${split.label} split`, story: splitStory(split, `split-${at}`, read.splits, kept, currency) }));
  const dividendMarks = dividends.map(({ exDate, amount }, at) => {
    const { days, foot } = daysAround(exDate, own, symbol, (day) => (day === exDate ? 'Ex-dividend day' : undefined));
    const story: DividendStory = {
      id: `dividend-${at}`,
      kind: 'dividend',
      title: `Dividend, ${amountWords(amount, read.currency)} a share`,
      when: `Ex-dividend day, ${formatSessionDay(exDate)}`,
      unit: unitOf(currency),
      days,
      total,
      foot: [
        ...foot,
        'Lyra does not have the pay day.',
        ...restated(splits.filter(({ date }) => date > exDate), read),
        ...(unitOf(read.currency) === 'Close' ? ['Lyra does not know its currency.'] : []),
      ],
    };
    return { day: exDate, short: amountWords(amount, read.currency), story };
  });

  const dayOf = new Map([...splitMarks, ...dividendMarks].map((mark) => [mark.story.id, mark] as const));
  const marksOn = (leftOf: (day: string) => number | null): MarksOn => {
    const placed = (marks: Array<{ day: string; story: MarkStory }>) => marks.flatMap(({ day, story }) => { const left = leftOf(day); return left === null ? [] : [{ id: story.id, left }]; });
    return {
      splits: joined(placed(splitMarks), TAG_TOO_CLOSE, (ids) => {
        const { short, day } = dayOf.get(ids[0]!)!;
        return ids.length === 1 ? { words: short, says: `${short}, ${longDay(day)}` } : { words: `${ids.length} splits`, says: `${ids.length} splits, newest ${short}, ${longDay(day)}` };
      }),
      dividends: joined(placed(dividendMarks), TOO_CLOSE, (ids) => {
        const { short, day } = dayOf.get(ids[0]!)!;
        return { words: short, says: ids.length === 1 ? `Dividend, ${short}, ${longDay(day)}` : `${ids.length} dividends, newest ${short}, ${longDay(day)}` };
      }),
    };
  };
  return {
    line: lines.map((view) => marksOn((day) => { const at = placeIn(view, own.dates, day); return at < 0 ? null : (at / (view.own.length - 1)) * 100; })),
    bars: bars.map(({ slots }) => marksOn((day) => { const at = slots.findIndex((slot) => slot.from <= day && day <= slot.to); return at < 0 ? null : ((at + 0.5) / slots.length) * 100; })),
    stories: Object.fromEntries([...dayOf.values()].map(({ story }) => [story.id, story])),
    none: read.splitsKnown !== false && splits.length + dividends.length === 0 ? 'No dividends or splits in the past year' : null,
    unread: read.splitsKnown !== false ? [] : ['Splits did not load.', ...(read.readAt.slice(0, 10) < through ? [`The dividends were last read on ${formatSessionDay(read.readAt.slice(0, 10))}, so a newer one can be missing.`, 'The prices are complete.'] : ['The dividends and prices are complete.'])],
  };
}
