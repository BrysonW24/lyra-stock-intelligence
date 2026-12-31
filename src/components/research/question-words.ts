import { formatSharePrice } from '@/lib/format';
import { dayLabel, localDayIso } from '@/lib/local-day';
import { newOnes, tickerNow, type Crossed, type Evidence, type Figures, type ResearchQuestion } from '@/lib/research-questions';
import { tradeCurrency } from '@/lib/symbols';
import type { Look } from '@/lib/use-research-questions';
import type { CurrentSnapshot } from '@/components/research/ResearchQueueView';

export const questionHref = (id: string) => `/saved?question=${encodeURIComponent(id)}`;
export const listed = (words: readonly string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
const capital = (words: string) => words.replace(/^./, (letter) => letter.toUpperCase());
/** The reader's own day of a stamp: "Tue 29 Dec". */
export const stampDay = (stamp: string) => dayLabel(localDayIso(new Date(stamp)));

const KINDS: [test: RegExp, one: string, many: string][] = [
  [/^Headline/, 'headline', 'headlines'],
  [/^SEC insider/, 'insider filing', 'insider filings'],
  [/^SEC fund/, 'fund filing', 'fund filings'],
  [/^US contract/, 'contract', 'contracts'],
  [/^SEC filing/, 'filing', 'filings'],
];

/** "A filing and a headline", "2 filings and a headline". */
export function kindWords(pieces: readonly Evidence[]): string {
  const counts = [...KINDS].reverse().flatMap(([test, one, many]) => {
    const found = pieces.filter(({ source }) => test.test(source)).length;
    return found === 0 ? [] : [found === 1 ? `${one === 'insider filing' ? 'an' : 'a'} ${one}` : `${found} ${many}`];
  });
  return capital(listed(counts));
}

export interface LookWords {
  kind: 'looking' | 'trouble' | 'none' | 'nothing' | 'found';
  headline: string;
  line?: string;
  /** What may have come and gone while nobody looked. */
  missing?: string;
  /** The list's own few words for it. */
  short?: string;
}

/** What is known of anything new. "Nothing new" is said only when everything Lyra reads for the company was read. */
export function lookWords(item: ResearchQuestion, look: Look | undefined, looking: boolean): LookWords {
  const last = item.checkedAt ? `This was last checked on ${stampDay(item.checkedAt)}.` : 'This has not been checked yet.';
  if (tickerNow(item.symbol) === null) return { kind: 'none', headline: 'Nothing new is looked for.', line: 'This company no longer trades on its own.' };
  if (look === undefined) return looking ? { kind: 'looking', headline: 'Checking for anything new' } : { kind: 'trouble', headline: 'New evidence did not load.', line: last };
  if (look === 'none') return { kind: 'none', headline: 'Nothing new is looked for here.', line: 'This copy of Lyra keeps no filings or headlines.' };
  if (look === 'failed') return { kind: 'trouble', headline: 'New evidence did not load.', line: last };
  if (look.failed.length > 0) return { kind: 'trouble', headline: look.read.length === 0 ? 'New evidence did not load.' : `${capital(listed(look.failed))} did not load.`, line: last };
  if (look.read.length === 0) return { kind: 'none', headline: 'Nothing new is looked for.', line: 'Lyra reads no filings or headlines for this company.' };
  const broken = Object.entries(item.brokenTo ?? {}).sort(([, a], [, b]) => b.localeCompare(a));
  const missing = broken.length > 0
    ? { missing: `${capital(listed(broken.map(([kind, day]) => `${kind} from before ${dayLabel(day)}`)))} may be missing.` } : {};
  const fresh = newOnes(item).length;
  if (fresh > 0) return { kind: 'found', headline: `${fresh} new to sort`, ...missing };
  // After a break only the days still kept can be spoken for.
  const since = broken[0] ? `Nothing new since ${dayLabel(broken[0][1])}` : null;
  return { kind: 'nothing', headline: since ?? 'Nothing new since you saved it', short: since ?? 'Nothing new', ...missing, line: `${capital(listed(look.read))} checked ${stampDay(item.checkedAt ?? new Date().toISOString())}` };
}

/** The scan's price and score for a company, as the record keeps them. */
export function figuresOf(current: CurrentSnapshot | undefined): Figures {
  if (!current) return {};
  return {
    ...(Number.isFinite(current.close) && current.close > 0 ? { price: current.close, ...(current.priceDay ? { priceDay: current.priceDay } : {}) } : {}),
    ...(typeof current.score === 'number' && Number.isFinite(current.score) ? { score: current.score, ...(current.scoreDay ? { scoreDay: current.scoreDay } : {}) } : {}),
  };
}

/** The scan's score for each company it read, with its day. A sample name has none. */
export const scoresOf = (signals: readonly { symbol: string; score: number | null; scoredDay?: string | null; sample?: boolean }[]): Record<string, Figures> =>
  Object.fromEntries(signals.flatMap(({ symbol, score, scoredDay, sample }) =>
    (sample || typeof score !== 'number' || !Number.isFinite(score) ? [] : [[symbol, { score, ...(scoredDay ? { scoreDay: scoredDay } : {}) }] as const])));

export const UNDER_LIMIT = 'Went under your limit';
/** "Closed at US$188.40 on Tue 29 Dec" */
export const crossedWords = ({ kind, hit }: Crossed, symbol: string): string =>
  (kind === 'price' ? `Closed at ${formatSharePrice(hit.at, tradeCurrency(symbol))} on ${dayLabel(hit.day)}` : `Scored ${hit.at} at the close of ${dayLabel(hit.day)}`);
