/**
 * The pictures ask-v3.html draws in an answer: the pulse line (frames 4, 5 and 5b), what moved the reader's portfolio
 * (frame 5), a company's five checks (frame 5b) and where the answer came from (frame 6). Pure, and all of it code's: the
 * AI writes none of it. The sums are Portfolio's own (`dayParts`) and the company page's own (`companyHealth`), so Ask
 * cannot say another figure than those pages do. One sum is also given to the AI: what moved the portfolio
 * (`bookDayFigures`), so the words over those bars give the same figures.
 */
import { usdShort } from '@/components/tickers/what-is-new';
import { dayMove } from '@/lib/day-move';
import { formatSignedPercent, formatWholeMoney } from '@/lib/format';
import { moveDayWords, moveSession } from '@/lib/home-words';
import { HOW_IT_WORKS_PAGE, howItWorks } from '@/lib/how-it-works-links';
import { DEFAULT_DAY_ZONE, localDayIso, withWeekday, writtenDay } from '@/lib/local-day';
import type { MarketContextSnapshot } from '@/lib/market-context';
import { rateCredit } from '@/lib/market/aud-per-usd';
import { dayParts, worthWhen } from '@/lib/portfolio-figures';
import { bookOf, currencyOf, isPriced, uniqueNames } from '@/lib/portfolio-totals';
import { priceSources, priceStampOf } from '@/lib/price-as-of';
import { companyHealth, DEBT_YEARS, HEALTH_NAMES, MIN_KNOWN, type HealthId } from '@/lib/sec/health';
import type { AnnualFigures } from '@/lib/sec/parse';
import { barsThatFit } from '@/lib/steps';
import { clockIn, zonePlace } from '@/lib/timezone';
import type { DashboardData, PortfolioHolding, SignalRow } from '@/types/scanner';

/* ---- What a question is about ---- */

const OWN_BOOK = /\bmy\s+(?:(?:whole|entire|own|stock|share|current)\s+)?(?:portfolio|holdings|shares|stocks|investments|book)\b/i;
const HOW_IT_WENT = /\bhow(?:'s|\s+(?:is|are|was|were|did|does|has|have))\b|\bwhat(?:'s|\s+(?:has\s+)?(?:moved|changed|happened))\b|\b(?:up|down|performing|performance|show|see)\b/i;
/** Another question about the book, or another span of time: the bars are one session's and would answer neither. */
const NOT_ONE_DAY = /\b(?:risk\w*|week\w*|month\w*|year\w*|quarter\w*|since|ever|so far|all[- ]time|20\d\d|weak\w*|strong\w*|scor\w*|set[- ]?ups?|tax\w*|dividends?|divers\w*|concentrat\w*|expos\w*|cash|goal|alerts?|news|earnings|report\w*|sector\w*|biggest|largest|smallest)\b/i;

/** "How is my portfolio doing?", "What moved my holdings today?": the whole book, over its latest session. */
export const asksHowBookWent = (question: string): boolean =>
  OWN_BOOK.test(question) && HOW_IT_WENT.test(question) && !NOT_ONE_DAY.test(question);

const ACCOUNTS = /\b(?:accounts|balance sheets?|annual reports?|debts?|in debt|solven(?:t|cy)|profitable|make a profit|making (?:a profit|money)|(?:financial(?:ly)?|company) (?:health|healthy|sound|strong)|financials|finances|health checks?|cash flow|free cash)\b/i;
const OWN_ACCOUNT = /\bmy\s+(?:\w+\s+)?accounts?\b/i;

/** "Are ADBE's accounts sound?": the business's own accounts, never the reader's account with Lyra. */
export const asksAboutAccounts = (question: string): boolean => ACCOUNTS.test(question) && !OWN_ACCOUNT.test(question);

/* ---- What moved the portfolio (frame 5) ---- */

/** The most bars one answer draws, as Home's card does. */
const BARS = 5;

export interface BookPicture {
  /** The largest lift first, the largest drag last. `rest` is the one bar for the names past the room. */
  bars: { name: string; money: number; text: string; rest?: true; plain?: true }[];
  /** Every name once, the largest holding first: the order the app gives its colours in. */
  names: string[];
  /** Names with a page of their own to open. */
  pages: string[];
  /** Who has no bar, and the exchange rate's own credit where one was used. */
  notes: string[];
}

const signedMoney = (value: number, currency: string) => {
  const whole = Math.round(value);
  return `${whole > 0 ? '+' : whole < 0 ? '-' : ''}${formatWholeMoney(Math.abs(value), currency)}`;
};
const upOrDown = (value: number, size: string) => `${value > 0 ? 'up' : 'down'} ${size}`;

/**
 * How far the book is from the S&P 500 on one session, or nothing. Said only when both moves are from the same trading
 * day and both are at its close, or both are of the day so far: two days are never set against each other.
 */
function againstIndex(pct: number, sources: Parameters<typeof moveSession>[0][], market: MarketContextSnapshot | null): string {
  const move = market?.source === 'live' ? market.sp500ChangePct : null;
  const day = market?.days?.sp500;
  const sessions = sources.map(moveSession);
  if (typeof move !== 'number' || !Number.isFinite(move) || !day || !sessions.length) return '';
  const moving = Boolean(market?.movingAt?.sp500);
  if (!sessions.every((session) => session?.day === day && session.open === moving)) return '';
  const points = Math.abs(pct - move).toFixed(1);
  return points === '0.0' ? ', level with the S&P 500' : `, ${points} points ${pct > move ? 'ahead of' : 'behind'} the S&P 500`;
}

type BookData = Pick<DashboardData, 'portfolio' | 'signals' | 'fx' | 'baseCurrency' | 'cashAvailable' | 'mode' | 'unavailable' | 'retiredSymbols'>;

/** An account's own saved book, and not a sample one or a read that failed. */
const ownBook = (data: BookData): boolean => !data.unavailable && data.mode === 'supabase' && data.portfolio.length > 0;

/**
 * The book's latest session, summed once: the bars and the lines the model is given are both read from it, so they
 * cannot give two figures. Null when there is no account's book, or when no move was read for any of it.
 */
function bookDay(data: BookData, market: MarketContextSnapshot | null, now: Date) {
  const holdings = data.portfolio;
  if (!ownBook(data)) return null;
  const signals = new Map(data.signals.filter((signal) => !signal.sample).map((signal) => [signal.symbol, signal]));
  const moveOf = (holding: PortfolioHolding) => dayMove(holding.symbol, { signal: signals.get(holding.symbol), holding });
  const counts = (holding: PortfolioHolding) => !holding.retired && !holding.splitCheck && !holding.splitUnclear && isPriced(holding);
  const total = bookOf(data);
  // With no currency saved the total converts nothing, so no bar is converted either.
  const aud = data.baseCurrency == null ? undefined : data.fx?.usdPer.AUD;
  const dayOf = (holding: PortfolioHolding) => moveOf(holding)!.day;
  const { figure, pushes } = dayParts(holdings, (holding) => (counts(holding) ? moveOf(holding)?.pct ?? null : null), total.currency, aud ? 1 / aud : null, (counted) => moveDayWords(counted.map(dayOf), now));
  if (figure.read === 0 || !pushes.length) return null;

  const read = holdings.filter((holding) => pushes.some((push) => push.symbol === holding.symbol));
  const whole = figure.pct !== null;
  const size = whole ? `${Math.abs(figure.pct!).toFixed(1)}%` : formatWholeMoney(Math.abs(figure.money), figure.currency);
  const flat = whole ? size === '0.0%' : Math.round(figure.money) === 0;
  const pulse = [
    flat ? `flat ${figure.when}` : `${upOrDown(figure.money, size)} ${figure.when}`,
    whole ? againstIndex(figure.pct!, read.map(dayOf), market) : `, from ${figure.read} of ${figure.of} holdings`,
  ].join('');
  return { holdings, signals, total, figure, pushes, read, pulse, moveOf };
}

/**
 * The signed-in reader's whole book over its latest session. Null when there is no account's book, or when no move was
 * read for any of it: the answer then has its words alone. A holding whose shares may not count a split, or with no
 * price or no move, is named as left out and never drawn as unmoved.
 */
export function bookPicture(data: BookData, market: MarketContextSnapshot | null, now: Date = new Date()): { pulse: string; book: BookPicture; sources: AskSource[] } | null {
  const day = bookDay(data, market, now);
  if (!day) return null;
  const { holdings, signals, total, figure, pushes, read, pulse } = day;

  const { own, rest } = barsThatFit(pushes, BARS);
  const bar = (name: string, money: number) => ({ name, money, text: signedMoney(money, figure.currency), ...(Math.round(money) === 0 ? { plain: true as const } : {}) });
  const worth = new Map<string, number>();
  for (const { holding, value } of total.valued) worth.set(holding.symbol, (worth.get(holding.symbol) ?? 0) + value);
  const names = uniqueNames(holdings).sort((a, b) => (worth.get(b) ?? 0) - (worth.get(a) ?? 0) || a.localeCompare(b));
  const converted = data.fx && read.some((holding) => currencyOf(holding) !== figure.currency);
  const left = figure.leftOut;
  const when = worthWhen(read.map(priceStampOf), now);
  const from = priceSources(read);
  return {
    pulse,
    book: {
      bars: [...own.map(({ symbol, money }) => bar(symbol, money)), ...(rest ? [{ ...bar(`${rest.count} others`, rest.money), rest: true as const }] : [])],
      names,
      pages: names.filter((name) => signals.has(name)),
      notes: [
        ...(left.length ? [`No move to count for ${left.length > 2 ? `${left.length} holdings` : left.join(' and ')}, so ${left.length > 1 ? 'they are' : 'it is'} left out`] : []),
        ...(converted ? rateCredit(data.fx!.asOf) : []),
      ],
    },
    sources: [
      { kind: 'holdings', name: 'Your holdings', detail: `${names.length} ${names.length === 1 ? 'name' : 'names'}`, href: '/portfolio' },
      {
        kind: 'prices', name: `${from} prices`,
        ...(when?.startsWith('At the ') ? { said: `${from} prices, ${when.slice('At the '.length)}` } : {}),
        ...(when ? { detail: when === 'now' ? 'Read while the market is open' : when } : {}),
      },
    ],
  };
}

/** The most holdings named one by one in the lines the model is given, as HOLDINGS names. The rest are one figure. */
const NAMED = 12;

export interface BookDay {
  /** The whole book's move, as the pulse line says it: "up 2.7% on Thursday". */
  whole: string;
  /** The same move in money, when it is every holding's. A part of the book says its money in `whole`. */
  wholeMoney: string | null;
  /** Each counted holding's part of it in money, the largest move first, with its own price move and that move's day. */
  parts: { symbol: string; money: string; price: string | null }[];
  /** The holdings past those named, added together. */
  rest: { count: number; money: string } | null;
  /** Holdings with no move to count: never unmoved. */
  leftOut: string[];
}

/**
 * The same session as figures, for the lines the model is given (`bookDayLines` in chat-context.ts): its words and the
 * bars under them are then one sum. 'unread' is a book with no move read for any of it. Null when there is no account's book.
 */
export function bookDayFigures(data: BookData, market: MarketContextSnapshot | null, now: Date = new Date()): BookDay | 'unread' | null {
  if (!ownBook(data)) return null;
  const day = bookDay(data, market, now);
  if (!day) return 'unread';
  const { figure, pushes, read, pulse, moveOf } = day;
  const money = (value: number) => signedMoney(value, figure.currency);
  const largest = [...pushes].sort((a, b) => Math.abs(b.money) - Math.abs(a.money) || a.symbol.localeCompare(b.symbol));
  const rest = largest.slice(NAMED);
  const price = (symbol: string) => {
    const holding = read.find((held) => held.symbol === symbol);
    const move = holding ? moveOf(holding) : null;
    return move ? `${formatSignedPercent(move.pct)} ${moveDayWords([move.day], now)}` : null;
  };
  return {
    whole: pulse,
    wholeMoney: figure.pct === null ? null : money(figure.money),
    parts: largest.slice(0, NAMED).map((push) => ({ symbol: push.symbol, money: money(push.money), price: price(push.symbol) })),
    rest: rest.length ? { count: rest.length, money: money(rest.reduce((sum, push) => sum + push.money, 0)) } : null,
    leftOut: figure.leftOut,
  };
}

/* ---- The names under an answer (frame 4) ---- */

/**
 * What the names drawn under an answer did, counted from the moves on their own rows. It counts those rows and says so:
 * the answer may name more. Nothing for one name, or when a row has no move to count.
 */
export function rowsPulse(signals: readonly SignalRow[], now?: Date): string | null {
  const count = signals.length;
  if (count < 2 || signals.some((signal) => signal.sample || !Number.isFinite(signal.priceChange1d))) return null;
  // As a row prints it: a move that rounds to nought is flat.
  const moves = signals.map((signal) => Math.round(signal.priceChange1d * 100));
  const groups = [
    { said: 'rose', count: moves.filter((move) => move > 0).length },
    { said: 'fell', count: moves.filter((move) => move < 0).length },
    { said: 'flat', count: moves.filter((move) => move === 0).length },
  ].filter((group) => group.count > 0);
  const [first, ...others] = groups;
  const did = (group: { said: string; count: number }, all = false) => (group.said === 'flat' ? `${all || group.count > 1 ? 'were' : 'was'} flat` : group.said);
  const when = moveDayWords(signals, now);
  if (!first) return null;
  if (!others.length) return `${count === 2 ? 'both' : `all ${count}`} names below ${did(first, true)} ${when}`;
  return [`${first.count} of the ${count} names below ${did(first)} ${when}`, ...others.map((group) => `${group.count} ${did(group)}`)].join(', ');
}

/* ---- A company's five checks (frame 5b) ---- */

export interface AccountsPicture {
  symbol: string;
  /** Each check that fails, with the figure that fails it. */
  fails: { name: string; why: string }[];
  passes: string[];
  /** Checks the filing has no figures for: neither a pass nor a fail. */
  missing: string[];
  /** Only when the debt check fails: what is owed, and the most that passes. */
  debt?: { owed: number; line: number; owedWords: string; lineWords: string };
}

const inUsd = (amount: number) => usdShort(amount) ?? 'US$0';
const percent = (value: number) => `${Math.abs(value).toFixed(1)}%`;

/** Why a check fails, in the filing's own figure. Each is said only for a check `companyHealth` failed. */
const WHY: Record<HealthId, (figures: AnnualFigures) => string> = {
  profit: ({ netIncome }) => (netIncome! < 0 ? `It lost ${inUsd(-netIncome!)} in the year` : 'It made no profit in the year'),
  cash: ({ freeCashFlow }) => (freeCashFlow! < 0 ? `It spent ${inUsd(-freeCashFlow!)} more than it brought in` : 'It spent all it brought in'),
  debt: ({ freeCashFlow }) => (freeCashFlow! > 0 ? 'Long-term debt is more than cash plus four years of free cash' : 'Long-term debt is more than its cash, and no free cash came in'),
  sales: ({ revenueGrowth }) => (percent(revenueGrowth!) === '0.0%' ? 'Sales did not grow' : `Sales fell ${percent(revenueGrowth!)} on the year before`),
  shares: ({ sharesGrowth }) => `Its share count rose ${percent(sharesGrowth!)} in a year`,
};

/** The checks on a company's latest annual accounts. Null when the filing has too few figures to count, as the company page says. */
export function accountsPicture(symbol: string, figures: AnnualFigures, cik?: number): { pulse: string; accounts: AccountsPicture; sources: AskSource[] } | null {
  const { checks, passed, known } = companyHealth(figures);
  if (known < MIN_KNOWN) return null;
  const of = (result: 'pass' | 'fail' | 'unknown') => checks.filter((check) => check.result === result);
  const failed = of('fail');
  const missing = of('unknown').map(({ name }) => name);
  const debt = failed.some(({ id }) => id === 'debt')
    ? { owed: figures.longTermDebt!, line: (figures.cash ?? 0) + Math.max(0, figures.freeCashFlow ?? 0) * DEBT_YEARS }
    : null;
  const pulse = [
    failed.length === 0 && !missing.length ? `all ${known} checks pass` : `${passed} of ${known} checks pass`,
    ...(failed.length ? [`${failed.length} ${failed.length === 1 ? 'fails' : 'fail'}`] : []),
    ...(missing.length ? [`${missing.length} not in the filing`] : []),
  ].join(', ');
  return {
    pulse,
    accounts: {
      symbol,
      fails: failed.map(({ id }) => ({ name: HEALTH_NAMES[id], why: WHY[id](figures) })),
      passes: of('pass').map(({ name }) => name),
      missing,
      ...(debt ? { debt: { ...debt, owedWords: inUsd(debt.owed), lineWords: inUsd(debt.line) } } : {}),
    },
    sources: [{
      kind: 'accounts', name: 'SEC annual accounts',
      said: `SEC annual accounts, year to ${writtenDay(figures.periodEnd).replace(/^\d+ /, '')}`,
      detail: `${symbol}, year to ${writtenDay(figures.periodEnd)}`,
      ...(cik ? { href: `https://www.sec.gov/edgar/browse/?CIK=${cik}` } : {}),
    }],
  };
}

/* ---- Where an answer came from (frame 6) ---- */

export type SourceKind = 'scan' | 'prices' | 'holdings' | 'accounts' | 'score' | 'guides' | 'calendar' | 'market' | 'economy' | 'record' | 'notes';

export interface AskSource {
  kind: SourceKind;
  /** Its name in the list one tap down. */
  name: string;
  /** Its words on the line under the answer, where they say more than the name: its time. */
  said?: string;
  /** What was read and when. */
  detail?: string;
  /** Where it opens: a page of Lyra's, or the source itself. */
  href?: string;
}

const CALENDAR = /\b(?:calendar|earnings|results|dividends?|ex[- ]?dates?|report(?:s|ing)?|coming up|this week|next week)\b/i;
const MARKET = /\bmarkets?\b/i;
const SCAN = /\b(?:scan\w*|radar|scor\w*|set[- ]?ups?|signals?|watch ?list|oversold|rsi|macd)\b/i;

/** Pages of the guides are pulled in for a word in common, so they are a source only for a question about how Lyra works. */
const HOW_LYRA_WORKS = /\blyra\b|\bhow\b[^?]*\b(?:work\w*|calculated|built|decide[sd]?)\b/i;

export interface AnswerSourcesInput {
  question: string;
  /** How many names the scan read. Sample rows are not counted: no source is ever named for them. */
  scanned: number;
  /** When the scan finished (ISO), and the reader's own zone. */
  scanAt: string | null | undefined;
  zone?: string;
  /** The names drawn under the answer with a price: each one's "Yahoo Finance, Wed 23 Dec". */
  priced: (string | undefined)[];
  /** Rows with a score are drawn. */
  scored: boolean;
  /** The reader's book and the company's accounts, where they are drawn. */
  book?: AskSource[];
  accounts?: AskSource[];
  /** Read for this answer, each only when it was. */
  guides?: boolean;
  calendar?: boolean;
  market?: string | null;
  economy?: boolean;
  record?: string[];
  notes?: string[];
}

/** "9:41pm" today, "Thu 24 Dec" on another day. Null for no time. */
function readAt(iso: string | null | undefined, zone: string, now: Date): { today: boolean; short: string; full: string } | null {
  const at = iso ? new Date(iso) : null;
  if (!at || !Number.isFinite(at.getTime())) return null;
  const day = localDayIso(at, zone);
  const today = day === localDayIso(now, zone);
  const clock = `${clockIn(at, zone)} ${zonePlace(zone)}`;
  return { today, short: today ? clockIn(at, zone) : withWeekday(day), full: today ? clock : `${withWeekday(day)}, ${clock}` };
}

/**
 * The sources of one answer, the nearest to what is drawn first. A read that was given to the AI but has nothing to do
 * with the question is not called a source here: the fold under the answer lists every read. The scan is one when a row
 * draws its score or the question is about it. An answer with none of these has no source line.
 */
export function answerSources(input: AnswerSourcesInput, now: Date = new Date()): AskSource[] {
  const zone = input.zone ?? DEFAULT_DAY_ZONE;
  const { question } = input;
  const scan = readAt(input.scanAt, zone, now);
  const market = input.market && MARKET.test(question) ? readAt(input.market, zone, now) : null;
  const elsewhere = [
    ...(input.calendar && CALENDAR.test(question) ? [{ kind: 'calendar' as const, name: "Lyra's calendar", detail: 'Dated events on file', href: '/calendar' }] : []),
    ...(market ? [{ kind: 'market' as const, name: 'Market snapshot', said: `Market snapshot, ${market.short}`, detail: `Index and price moves, ${market.full}` }] : []),
    ...(input.economy ? [{ kind: 'economy' as const, name: 'ABS and RBA figures', detail: "The economy page's own", href: '/economy' }] : []),
    ...(input.record ?? []).map((name) => ({ kind: 'record' as const, name })),
    ...(input.notes ?? []).map((name) => ({ kind: 'notes' as const, name })),
    ...(input.guides && HOW_LYRA_WORKS.test(question) ? [{ kind: 'guides' as const, name: "Lyra's own guides", detail: 'How Lyra works', href: HOW_IT_WORKS_PAGE }] : []),
  ];
  const days = [...new Set(input.priced)];
  const [source, day] = (days.length === 1 ? days[0] ?? '' : '').split(', ');
  return [
    // What the picture is drawn from comes first, before the scan's own rows on the names in the words.
    ...(input.book ?? []),
    ...(input.accounts ?? []),
    ...(input.scanned > 0 && (input.scored || SCAN.test(question)) ? [{
      kind: 'scan' as const,
      name: scan?.today ? "Today's scan" : "Lyra's last scan",
      ...(scan ? { said: `${scan.today ? "Today's scan" : "Lyra's last scan"}, ${scan.short}` } : {}),
      detail: `${input.scanned} ${input.scanned === 1 ? 'name' : 'names'} read${scan ? ` · ${scan.full}` : ''}`,
      href: '/radar',
    }] : []),
    // The book's own prices are its source already.
    ...(input.priced.length && !input.book?.length ? [{ kind: 'prices' as const, name: `${source || 'Yahoo Finance'} prices`, detail: day ? `Prices and daily closes · ${day}` : 'Prices and daily closes · each row says its day' }] : []),
    ...elsewhere,
    ...(input.scored ? [{ kind: 'score' as const, name: 'How the score works', detail: 'Price and volume only', href: howItWorks('score') }] : []),
  ];
}

export const pulseLine = (pulse: string | null | undefined): string | undefined => (pulse ? `Pulse: ${pulse}` : undefined);
