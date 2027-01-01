'use client';

import { ChevronDown, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState, useTransition } from 'react';
import { Action, CompareTable, HeadlineFigure, ICON, ListCard, Notice, SourceLine } from '@/components/ScreenKit';
import { ChartOutline, LinesChart, seriesLook, type SeriesSlot } from '@/components/ScreenKitCharts';
import { SpanSwitch, TextField } from '@/components/ScreenKitForms';
import { Sentences } from '@/components/Sentences';
import { TickerLogo } from '@/components/TickerLogo';
import { hourlyMark } from '@/components/HourlyBarsMark';
import { AsOfMark } from '@/components/tickers/AsOfMark';
import { DataMark } from '@/components/phone/DataLabel';
import { ComparePlaces } from '@/components/places/ComparePlaces';
import { usePlaces } from '@/components/places/usePlaces';
import { placesDay } from '@/components/places/words';
import { SKELETON } from '@/components/phone/Figure';
import { ScoreLabel } from '@/components/track-record/ScoreLabel';
import { TAP } from '@/lib/tap';
import type { DashboardData, SignalRow } from '@/types/scanner';
import type { ComparedCompanies, UnreadFigures } from '@/lib/comparison-company';
import { COMPARE_SPANS, SPAN_WORDS, compareFootDays, compareLines, type CompareSpan } from '@/lib/comparison-lines';
import { loadLocalHoldings } from '@/lib/local-portfolio';
import { besideAName, moveSession, moveWithDay } from '@/lib/home-words';
import { dayLabel, localDayIso, noYear, sessionDayWords, withWeekday, writtenDay } from '@/lib/local-day';
import type { ClosesBySymbol } from '@/lib/portfolio-lines';
import { scoreDayWords } from '@/lib/mark-price';
import { listingOf, priceDaysWords, sharedCloseDay } from '@/lib/price-as-of';
import { byTicker } from '@/lib/score-words';
import { secTicker } from '@/lib/sec/identity';
import { formatListingPrice, formatNumber, formatSignedNumber, formatSignedPercent } from '@/lib/format';
import { holdingsKey } from '@/lib/request-holding-actions';
import { requestHoldingCloses } from '@/lib/request-holding-closes';
import { comparedDelta } from '@/lib/score-comparison';
import type { Places } from '@/lib/research/places';

/**
 * Compare names, as explore-comparison-v3.html draws it: the chosen names as rows under the field, each leading
 * with its price and the day's move; then which name did better, as one line a name on one chart, each a percent
 * from the same day; then the figures side by side. The score and what it is made of are one tap down, behind
 * "Scores and signals". A tap on a figure's name sorts the names by it.
 *
 * Where Lyra's own scan runs, the score and its change come out of there to a card of their own, and under them is each
 * name's place on all nine kinds of evidence (mockups/nine-factor-beside-score-v3.html). What is left one tap down is then
 * "Signals". A place sorts nothing.
 *
 * The lines are each name's daily closes, the record the stock page draws. P/E, sales growth and operating margin are
 * from each company's own filings (src/lib/comparison-company.ts). Every other figure is the latest scan's, as the
 * engine computed it. A line is a company and not a gain or a loss, so it takes a series colour,
 * never green or red; the dashed line is the start, 0%.
 */

type Tone = 'up' | 'down' | 'flat';
const signedTone = (value: number): Tone => (value > 0 ? 'up' : value < 0 ? 'down' : 'flat');
const TONE_TEXT: Record<Tone, string> = { up: 'text-positive', down: 'text-negative-soft', flat: 'text-ink-2' };

/** A figure the engine has not given (missing, NaN or infinite) prints as "-" and sorts last. */
const known = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value);
/** The score as the page prints it, so two names that both read 80 are the same score. */
const shownScore = (s: SignalRow) => (known(s.score) ? Math.round(s.score) : null);

type Measure = { name: string; read: (s: SignalRow) => number | null; format: (value: number, s: SignalRow) => string; signed?: boolean; /** Why there is no figure, where that is known. */ none?: (s: SignalRow) => string | null };

/** The day's move. A stored row whose move was not read holds NaN, never 0: it prints "-" and sorts last, and is not a flat day. */
const dayChange = (s: SignalRow) => s.priceChange1d;
/** A price that is not above zero is not a price. */
const price = (s: SignalRow) => (known(s.close) && s.close > 0 ? s.close : null);

/** The move's own name for sorting; the row is headed by its session (moveHeading). */
const MOVE = 'Day move';
/** The period's own name for sorting; the row is headed by the period picked ("3 months"). */
const OVER = 'Over the period';
/** The session a name's move is from: "Today" only while that day's own session is open, else its date. Null when none is stored. */
function sessionOf(s: SignalRow, now: Date): string | null {
  const session = s.sample ? null : moveSession(s);
  if (!session) return null;
  return session.open && session.day === localDayIso(now, listingOf(s.symbol).zone) ? 'Today' : dayLabel(session.day);
}
/** One session heads the row by name. Names from different sessions cannot share one, so each figure then carries its own. */
function moveHeading(names: SignalRow[], now: Date): { heading: string; each: boolean } {
  const sessions = new Set(names.filter((s) => known(dayChange(s))).map((s) => sessionOf(s, now)));
  const [only] = sessions;
  if (sessions.size > 1) return { heading: 'Last session', each: true };
  return { heading: !only ? 'Last session' : only === 'Today' ? only : `Move on ${only}`, each: false };
}

const DAY_MOVE: Measure = { name: MOVE, read: dayChange, format: (v) => formatSignedPercent(v), signed: true };
/** The table on the page: what the price did and where it sits. */
const FIGURES: Measure[] = [
  { name: 'Above 60-day low', read: (s) => s.distanceFromLow, format: (v) => `${formatNumber(v, 1)}%` },
  { name: 'Volume vs usual', read: (s) => s.volumeRatio, format: (v) => `${formatNumber(v, 2)}x` },
];
/** One tap down: the score and what it is made of. */
const SCORES: Measure[] = [
  { name: 'Score', read: shownScore, format: (v) => `${v}` },
  { name: 'Change in score', read: comparedDelta, format: (v) => formatSignedNumber(v, 0), signed: true },
  { name: 'Momentum (RSI)', read: (s) => s.rsi, format: (v) => formatNumber(v, 1) },
  { name: 'Trend (MACD)', read: (s) => s.macdHistogram, format: (v) => formatSignedNumber(v, 2), signed: true },
];

const cell = (m: Measure, s: SignalRow): { text: string; tone?: Tone } => {
  const value = m.read(s);
  if (!known(value)) return { text: m.none?.(s) ?? '-' };
  return { text: m.format(value, s), tone: m.signed ? signedTone(value) : undefined };
};

/** Known figures in the chosen direction, missing ones last either way, ties by ticker. */
function orderNames(names: SignalRow[], m: Measure, direction: 'ascending' | 'descending'): SignalRow[] {
  return [...names].sort((a, b) => {
    const x = m.read(a);
    const y = m.read(b);
    if (known(x) !== known(y)) return known(x) ? -1 : 1;
    if (known(x) && known(y) && x !== y) return direction === 'descending' ? y - x : x - y;
    return byTicker(a, b);
  });
}

const MOST = 6;
const CARD = 'terminal-panel min-w-0 rounded-panel';

type Sort = { measure: string; direction: 'ascending' | 'descending' };
/** A chosen name and the series colour it keeps for as long as it is chosen. */
type Chosen = { symbol: string; slot: number };
/** The first series colour no chosen name has: a name added after one is removed takes the colour left free. */
function freeSlot(picks: Chosen[]): number {
  const used = new Set(picks.map((pick) => pick.slot));
  let slot = 0;
  while (used.has(slot)) slot += 1;
  return slot;
}
const inOrder = (symbols: string[]): Chosen[] => symbols.map((symbol, slot) => ({ symbol, slot }));
const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] ?? '');

const NO_COMPANIES: ComparedCompanies = {};
/** What the price is for the business behind it. No colour: a higher figure here is not a gain. */
const companyFigures = (companies: ComparedCompanies): Measure[] => [
  { name: 'P/E', read: (s) => companies[s.symbol]?.priceToProfit ?? null, format: (v) => formatNumber(v, 1), none: (s) => (companies[s.symbol]?.loss ? 'Loss' : null) },
  { name: 'Sales growth', read: (s) => companies[s.symbol]?.salesGrowth ?? null, format: (v) => formatSignedPercent(v) },
  { name: 'Operating margin', read: (s) => companies[s.symbol]?.operatingMargin ?? null, format: (v) => `${formatNumber(v, 1)}%` },
];
/** Asks the server again and keeps the names the reader picked, which a reload would lose. */
function CompanyRetry({ unread }: { unread: UnreadFigures }) {
  const router = useRouter();
  const [asking, startAsking] = useTransition();
  return (
    <div aria-busy={asking || undefined} className="grid gap-[8px] border-t border-line py-[12px]">
      <p role="status" className="text-sub text-ink-2">{unread} did not load.</p>
      <Action quiet onClick={() => startAsking(() => router.refresh())}>Try again</Action>
    </div>
  );
}
/** Whose figures those are, the time they cover, and the report each company's are from. Two companies' years can end on different days, and then each says its own. */
function companySource(names: SignalRow[], companies: ComparedCompanies): string[] {
  const read = names.flatMap((s) => companies[s.symbol] ?? []);
  const yearly = names.flatMap(({ symbol }) => {
    const company = companies[symbol];
    return company?.yearTo && (company.salesGrowth !== null || company.operatingMargin !== null) ? [{ symbol, yearTo: company.yearTo, report: company.report }] : [];
  });
  const years = new Set(yearly.map(({ yearTo }) => yearTo));
  const [only] = years;
  return [
    ...(read.some((company) => company.loss || company.priceToProfit !== null) ? ['P/E: SEC filings, last four quarters'] : []),
    ...(only ? [years.size > 1 ? 'Sales, margin: SEC, latest full years' : `Sales, margin: SEC, year to ${writtenDay(only)}`] : []),
    ...yearly.flatMap(({ symbol, yearTo, report }) => (report ? [`${symbol}: ${years.size > 1 ? `year to ${writtenDay(yearTo)}, ` : ''}${report.form} filed ${writtenDay(report.filed)}`] : [])),
  ];
}

/** `start` is the name a link brought the reader here for: it is chosen first, in place of their own names. */
export function ComparisonLab({ data, start, companies = NO_COMPANIES, unread = null, places: placesRead }: { data: DashboardData; start?: string; companies?: ComparedCompanies; unread?: UnreadFigures | null; /** Still being read when the page is drawn. Left out where Lyra's own scan is not running. */ places?: Promise<Places | null> }) {
  const places = usePlaces(placesRead);
  const scanned = data.signals;
  const bySymbol = useMemo(() => new Map(scanned.map((s) => [s.symbol, s])), [scanned]);
  const industry = useMemo(() => new Map(data.tickers.map((t) => [t.symbol, t.industry])), [data.tickers]);

  // An account must never pick up a different reader's device-only book.
  const portfolioNames = () => {
    const holdings = data.unavailable ? [] : data.mode === 'supabase' ? data.portfolio : loadLocalHoldings();
    return [...new Set(holdings.map((holding) => holding.symbol.toUpperCase()).filter((symbol) => bySymbol.has(symbol)))].slice(0, 6);
  };
  const [portfolioMissing, setPortfolioMissing] = useState(false);
  // Nothing is chosen for the reader: the name they came with, their own names, or the render's "Pick two names to compare".
  const came = start !== undefined && bySymbol.has(start);
  const [picks, setPicks] = useState<Chosen[]>(came ? inOrder([start]) : []);
  const selected = picks.map((pick) => pick.symbol);
  const [search, setSearch] = useState('');
  // The names stay in the order they were chosen, which is the order of the rows above, until a figure is tapped.
  const [sort, setSort] = useState<Sort | null>(null);
  const [full, setFull] = useState(false);
  const [span, setSpan] = useState<CompareSpan>('3M');
  const [scoresOpen, setScoresOpen] = useState(false);
  const scoresId = useId();
  const [read, setRead] = useState<{ key: string; closes: ClosesBySymbol | null } | null>(null);
  const [retry, setRetry] = useState(0);
  const retryFocus = useRef<string | null>(null);
  const retryBox = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLElement>(null);

  // Start from the reader's own names when Lyra scans any of them.
  useEffect(() => {
    if (came) return;
    const owned = portfolioNames();
    if (owned.length > 0) setPicks(inOrder(owned));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chosen = selected.map((t) => bySymbol.get(t)).filter((s): s is SignalRow => Boolean(s));
  // A sample row's figures are made up, so real closes are never drawn beside them.
  const charted = chosen.length >= 2 && !chosen.some((s) => s.sample);
  const key = charted ? holdingsKey(chosen) : '';
  useEffect(() => {
    if (!key) return undefined;
    let live = true;
    // A year of daily closes covers the three periods, and is read once for them all.
    requestHoldingCloses(key, '1y').then((closes) => {
      if (live) setRead({ key, closes });
    });
    return () => {
      live = false;
    };
  }, [key, retry]);
  const ready = key && read?.key === key ? read : null;
  const drawn = ready ? compareLines(chosen.map((s) => s.symbol), ready.closes, span) : null;
  useEffect(() => {
    if (retryFocus.current !== key) {
      retryFocus.current = null;
      return;
    }
    const panel = resultRef.current;
    if (!panel) return;
    // Keep a keyboard user's place as the focused retry button disappears.
    if (!ready) {
      if (document.activeElement === document.body) panel.focus({ preventScroll: true });
      return;
    }
    retryFocus.current = null;
    if (document.activeElement !== panel && document.activeElement !== document.body) return;
    const target = retryBox.current?.querySelector('button') ?? panel;
    target.focus({ preventScroll: true });
  }, [key, ready]);
  const over = new Map((drawn?.lines ?? []).map((line) => [line.symbol, line]));
  // One colour a name, on its row and on its line.
  const slotOf = (symbol: string): SeriesSlot => picks.find((pick) => pick.symbol === symbol)?.slot ?? 'other';

  const OVER_PERIOD: Measure = { name: OVER, read: (s) => over.get(s.symbol)?.changePct ?? null, format: (v) => formatSignedPercent(v), signed: true };
  // A row is drawn once one chosen name has its figure, or a loss in place of a P/E: never a row of dashes.
  const filed = companyFigures(companies).filter((m) => chosen.some((s) => known(m.read(s)) || Boolean(m.none?.(s))));
  // Only a US company has these figures, so a failed read is not said of names that would have none.
  const unreadHere = chosen.some((s) => !s.sample && secTicker(s.symbol) !== null) ? unread : null;
  const figures = [DAY_MOVE, ...(charted ? [OVER_PERIOD] : []), ...FIGURES, ...filed];
  const measure = sort ? [...figures, ...SCORES].find((m) => m.name === sort.measure) : undefined;
  const ordered = sort && measure ? orderNames(chosen, measure, sort.direction) : chosen;
  // The table is only drawn once names are chosen in the browser, so reading the clock here never differs from the server.
  const now = new Date();
  const move = moveHeading(chosen, now);
  const headed = (name: string) => (name === MOVE ? move.heading : name === OVER ? SPAN_WORDS[span] : name);
  const named = (heading: string) => (heading === move.heading ? MOVE : heading === SPAN_WORDS[span] ? OVER : heading);
  const figure = (m: Measure, s: SignalRow) => {
    const shown = cell(m, s);
    const session = m.name === MOVE && move.each && known(m.read(s)) ? sessionOf(s, now) : null;
    // A change from part-way through the period says where it starts, so it is not read beside a full one.
    const line = m.name === OVER ? over.get(s.symbol) : undefined;
    const when = session ?? (line?.late ? `from ${noYear(line.from)}` : null);
    return when ? { ...shown, text: `${shown.text} ${when}` } : shown;
  };
  const table = (measures: Measure[], what: string) => ({
    caption: `${ordered.map((s) => s.symbol).join(', ')}: ${what}${sort && measure ? `, ordered by ${headed(sort.measure).toLowerCase()}` : ''}`,
    names: ordered.map((s) => s.symbol),
    rows: measures.map((m) => ({ measure: headed(m.name), values: ordered.map((s) => figure(m, s)) })),
    sorted: sort && measures.some((m) => m.name === sort.measure) ? { ...sort, measure: headed(sort.measure) } : undefined,
    // First tap on a figure sorts high to low; a second tap on the same one turns it round.
    onSort: (heading: string) =>
      setSort((prev) => ({ measure: named(heading), direction: prev?.measure === named(heading) && prev.direction === 'descending' ? 'ascending' : 'descending' })),
  });

  // At six, a seventh name is refused out loud; the list is left as the reader made it.
  const add = (symbol: string) => {
    if (selected.includes(symbol)) return;
    if (selected.length >= MOST) {
      setFull(true);
      return;
    }
    // The reader has now made a choice of their own, so "your choice is unchanged" no longer describes it.
    setPortfolioMissing(false);
    setPicks([...picks, { symbol, slot: freeSlot(picks) }]);
    setSearch('');
  };
  const remove = (symbol: string) => {
    setFull(false);
    setPortfolioMissing(false);
    setPicks((prev) => prev.filter((pick) => pick.symbol !== symbol));
  };
  const usePortfolio = () => {
    const owned = portfolioNames();
    setPortfolioMissing(!owned.length);
    if (owned.length > 0) {
      setFull(false);
      setPicks(inOrder(owned));
    }
  };

  const query = search.trim().toLowerCase();
  const matches = query
    ? scanned.filter((s) => !selected.includes(s.symbol) && (s.symbol.toLowerCase().includes(query) || s.companyName.toLowerCase().includes(query))).slice(0, 8)
    : [];
  // Every price figure is the scan's, so one line covers them: whose prices, and the close they share or the days they are from.
  const stamps = chosen.map((s) => ({ symbol: s.symbol, stamp: s.lastUpdated, priceDay: s.priceDay, priceFinal: s.priceFinal }));
  const closeDay = sharedCloseDay(stamps);
  // A sample row's figures are made up, so no day is claimed for them.
  const priced = chosen.length > 0 && !chosen.some((s) => s.sample) ? `Prices: Yahoo Finance, ${closeDay ? `to ${closeDay}` : priceDaysWords(stamps)}` : null;
  const about = (s: SignalRow) => [s.companyName, industry.get(s.symbol)].filter(Boolean).join(' · ');
  /**
   * A chosen row's move with the day it is from, short enough to leave the company room: "+1.2% today", "+1.2% Fri".
   * "today" only while that day's own session is open, as the table's heading has it. No day stored: "Day not known".
   */
  const moved = (s: SignalRow): { text: string; tone: Tone } | null => {
    const change = dayChange(s);
    if (!known(change)) return null;
    const figure = formatSignedPercent(change);
    // A sample row's figure is made up, so no day is claimed for it.
    if (s.sample) return { text: figure, tone: signedTone(change) };
    const session = moveSession(s);
    const when = !session ? null : session.open && session.day === localDayIso(now, listingOf(s.symbol).zone) ? 'today' : `on ${sessionDayWords(session.day, now)}`;
    const said = moveWithDay(figure, when);
    return { text: besideAName(said.text), tone: said.known ? signedTone(change) : 'flat' };
  };
  const unscored = chosen.filter((s) => shownScore(s) === null).map((s) => s.symbol);
  // A score counts to a close of its own, which can be the one before the price: it says which, or that it was not kept.
  const scored = unscored.length < chosen.length ? scoreDayWords(chosen) ?? 'Scores: Lyra, not every close was recorded' : null;

  // The score leads beside its place. With no places to show, it stays with what it is made of, as it was.
  const lead = places.state === 'none' ? [] : SCORES.slice(0, 2);
  const placed = lead.length > 0 && chosen.length >= 2;
  const below = lead.length ? { name: 'Signals', measures: SCORES.slice(2), what: 'signals' } : { name: 'Scores and signals', measures: SCORES, what: 'scores and signals' };
  const scoreNotes = (
    <>
      {unscored.length ? (
        <p className="mt-[8px] text-xs text-ink-2">
          {unscored.length === chosen.length ? 'Not scored yet.' : `${list(unscored)} ${unscored.length > 1 ? 'are' : 'is'} not scored yet.`}
        </p>
      ) : null}
      <ScoreLabel />
    </>
  );

  return (
    <div className="space-y-[12px]">
      <TextField label="Add a name" value={search} onChange={(next) => { setSearch(next); setFull(false); }} placeholder="Any name in the scan" input={{ autoCapitalize: 'characters', autoComplete: 'off', enterKeyHint: 'search' }} />

      {query ? (
        matches.length ? (
          <ListCard label="Names to add">
            {matches.map((s) => (
              <NameRow key={s.symbol} signal={s} about={about(s)} onAdd={() => add(s.symbol)} />
            ))}
          </ListCard>
        ) : (
          <p role="status" className="text-sub text-ink-2">
            Not in the latest scan.
          </p>
        )
      ) : null}

      {full ? <Notice headline="Six at most." lines={['Remove one to add another.']} /> : null}

      {portfolioMissing ? <Notice headline="No holdings match the latest scan." lines={['Your choice is unchanged.']} /> : null}

      {/* From 1280 the names and the chart are on the left, with both tables beside them. */}
      <div className={`grid min-w-0 gap-[12px] ${chosen.length >= 2 ? 'xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-[16px]' : ''} ${placed ? 'xl:grid-rows-[auto_1fr_auto]' : ''}`} data-compare>
        <div className={`grid min-w-0 gap-[12px] ${placed ? 'xl:col-start-1 xl:row-span-2 xl:row-start-1' : ''}`}>
          {chosen.length ? (
            <ListCard label="Chosen names">
              {chosen.map((s) => (
                <NameRow key={s.symbol} signal={s} about={s.companyName} slot={charted ? slotOf(s.symbol) : undefined} price={price(s)} move={moved(s)} onRemove={() => remove(s.symbol)} asOf />
              ))}
            </ListCard>
          ) : null}

          {chosen.length < 2 ? (
            <Notice headline={chosen.length ? 'Add one more name to compare.' : 'Pick two names to compare.'} lines={chosen.length ? undefined : ['Or start from your portfolio.']} />
          ) : null}

          {charted ? (
            <section ref={resultRef} tabIndex={-1} aria-label="Over time" aria-busy={ready ? undefined : true} className={`${CARD} p-[16px]`}>
              <OverTime span={span} lines={drawn} read={Boolean(ready)} chosen={chosen.map((s) => s.symbol)} />
              {ready && !drawn ? (
                <div ref={retryBox} className="mt-[8px]">
                  <Action quiet onClick={() => {
                    retryFocus.current = retryBox.current?.contains(document.activeElement) ? key : null;
                    setRead(null);
                    setRetry((n) => n + 1);
                  }}>Try again</Action>
                </div>
              ) : null}
              {!ready || drawn ? (
                <div className="mt-[8px]">
                  <SpanSwitch label="Period" value={span} onChange={setSpan} options={COMPARE_SPANS.map((value) => ({ value, label: value }))} />
                </div>
              ) : null}
              {!ready ? (
                <div className="mt-[8px]">
                  <ChartOutline tall={176} />
                  <span className="sr-only">Reading the daily prices</span>
                </div>
              ) : drawn ? (
                <div className="mt-[8px]">
                  <LinesChart
                    lines={drawn.lines.map((line) => ({ name: line.symbol, points: line.points, slot: slotOf(line.symbol) }))}
                    days={compareFootDays(drawn.days)}
                    label={`${list(drawn.lines.map((line) => line.symbol))} over ${SPAN_WORDS[span]}, each from its close on ${withWeekday(drawn.days[0]!)}${drawn.lines.some((line) => line.late) ? ' or its first stored day after it' : ''}: ${drawn.lines.map((line) => `${line.symbol} ${formatSignedPercent(line.changePct)}${line.late ? ` from ${noYear(line.from)}` : ''}`).join(', ')}`}
                  />
                </div>
              ) : null}
            </section>
          ) : null}
        </div>

        {placed ? (
          <>
            <section aria-label="Score" data-score-lead className={`${CARD} min-w-0 px-4 pb-[12px] xl:col-start-2 xl:row-start-1`}>
              <CompareTable {...table(lead, 'score')} />
              {scoreNotes}
            </section>
            {/* Across the page from 1280, where a column a name does not fit beside the chart. An example has no place, and none is said to be missing for it. */}
            <div className="min-w-0 xl:col-span-2 xl:row-start-3">
              <ComparePlaces names={ordered.filter((s) => !s.sample).map((s) => ({ symbol: s.symbol, companyName: s.companyName, slot: charted ? slotOf(s.symbol) : undefined }))} read={places} />
            </div>
          </>
        ) : null}
        {chosen.length >= 2 ? (
          <div className={`grid min-w-0 gap-[12px] ${placed ? 'xl:col-start-2 xl:row-start-2' : ''}`}>
            <section aria-label="Side by side" className={`${CARD} px-4`}>
              <CompareTable {...table(figures, 'side by side')} />
              {unreadHere ? <CompanyRetry unread={unreadHere} /> : null}
            </section>
            <section aria-label={below.name} className={`${CARD} px-4`}>
              {/* On a phone the scores are one tap down. From 1280 both tables are open, under a plain heading. */}
              <button
                type="button"
                aria-expanded={scoresOpen}
                aria-controls={scoresId}
                onClick={() => setScoresOpen((was) => !was)}
                className="flex min-h-[52px] w-full items-center justify-between gap-[12px] text-left text-body font-semibold text-ink xl:hidden"
              >
                {below.name}
                <ChevronDown aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className={`shrink-0 text-ink-3 transition-transform ${scoresOpen ? 'rotate-180' : ''}`} />
              </button>
              <h2 className="hidden pt-[16px] text-body font-[650] text-ink xl:block">{below.name}</h2>
              <div id={scoresId} data-scores className={`pb-[12px] ${scoresOpen ? '' : 'hidden xl:block'}`}>
                <CompareTable {...table(below.measures, below.what)} />
                {lead.length ? null : scoreNotes}
              </div>
            </section>
          </div>
        ) : null}
      </div>

      <Action quiet={chosen.length > 0} wide onClick={usePortfolio}>
        Use my portfolio
      </Action>
      {priced ? <SourceLine lines={[{ text: priced }, ...(scored ? [{ text: scored }] : []), ...(chosen.length >= 2 && placesDay(places.places) ? [{ text: placesDay(places.places)! }] : []), ...(chosen.length >= 2 ? companySource(chosen, companies).map((text) => ({ text })) : [])]} /> : <SourceLine source="Scores: the latest scan" />}
    </div>
  );
}

/**
 * Which name did better over the period, as the drawing's lead figure: the one ahead with its change, the others in
 * the small line. Changes are compared as printed, so two names that both read +8.9% are level. A name whose record
 * starts part-way through the period says the day its line starts; one with no daily prices says it has no line.
 */
function OverTime({ span, lines, read, chosen }: { span: CompareSpan; lines: ReturnType<typeof compareLines>; read: boolean; chosen: string[] }) {
  const words = SPAN_WORDS[span];
  // The headline's room while the prices are read, so the chart under it does not move when they arrive.
  if (!read) {
    return (
      <div aria-hidden className="grid gap-[8px] pb-[4px]">
        <span data-skeleton className={`block h-[16px] w-1/2 ${SKELETON}`} />
        <span data-skeleton className={`block h-[34px] w-3/5 ${SKELETON}`} />
        <span data-skeleton className={`block h-[16px] w-2/5 ${SKELETON}`} />
      </div>
    );
  }
  if (!lines) {
    return (
      <p className="text-sub text-ink-2">
        <Sentences plain headline="The daily prices could not be read just now." lines={['No chart is drawn.']} />
      </p>
    );
  }
  const shown = (pct: number) => formatSignedPercent(pct);
  // Only names with the whole period can be ahead or level: a change over four weeks is not a better year.
  const whole = lines.lines.filter((line) => !line.late);
  const ranked = [...(whole.length ? whole : lines.lines)].sort((a, b) => b.changePct - a.changePct || a.symbol.localeCompare(b.symbol));
  const top = ranked[0]!;
  const level = ranked.filter((line) => shown(line.changePct) === shown(top.changePct));
  // The others follow in the order they were chosen, the order of the rows above.
  const others = lines.lines.filter((line) => !level.includes(line)).map((line) => `${line.symbol} ${shown(line.changePct)}`).join(' · ');
  const late = lines.lines.filter((line) => line.late).map((line) => `${line.symbol} starts ${noYear(line.from)}, its first stored day.`);
  const missing = chosen.filter((symbol) => !lines.lines.some((line) => line.symbol === symbol));
  const facts = [...late, ...(missing.length ? [`${list(missing)} ${missing.length > 1 ? 'have' : 'has'} no daily prices, so no line.`] : [])];
  return (
    <>
      {ranked.length === 1 ? (
        <HeadlineFigure label={`Over ${words}`} value={`${top.symbol} ${shown(top.changePct)}`} note={others || undefined} />
      ) : level.length > 1 ? (
        <HeadlineFigure label={`Level over ${words}`} value={shown(top.changePct)} note={[list(lines.lines.filter((line) => level.includes(line)).map((line) => line.symbol)), others].filter(Boolean).join(' · ')} />
      ) : (
        <HeadlineFigure label={`Ahead over ${words}`} value={`${top.symbol} ${shown(top.changePct)}`} note={others} />
      )}
      {facts.length ? (
        <p className="mt-[2px] text-xs text-ink-3">
          <Sentences plain headline={facts[0]!} lines={facts.slice(1)} />
        </p>
      ) : null}
    </>
  );
}

/**
 * A name in a list: logo, ticker, company and industry. A name to add ends in the word Add. A chosen name carries
 * the colour of its line, leads with its price and the day's move, and ends in a cross that removes it.
 */
function NameRow({ signal, about, onAdd, onRemove, slot, price: close, move, asOf = false }: {
  signal: SignalRow;
  about: string;
  onAdd?: () => void;
  onRemove?: () => void;
  /** The colour of this name's line, where a chart is drawn. */
  slot?: SeriesSlot;
  price?: number | null;
  move?: { text: string; tone: Tone } | null;
  asOf?: boolean;
}) {
  // A name you add from has only "Add" beside it, so its company stays under its ticker. A chosen one has a price and a
  // cross beside it: under 375px its company takes a line of its own, the row's whole width, so no word is ever broken.
  const chosen = Boolean(onRemove);
  const named = Boolean(about) || (asOf && signal.priceFinal === false);
  const both = !named ? '' : chosen ? 'min-[375px]:row-span-2' : 'row-span-2';
  return (
    <li data-chosen-row={chosen ? '' : undefined} className="grid min-h-[52px] grid-cols-[auto_minmax(min-content,1fr)_minmax(0,auto)_auto] items-center gap-x-[8px] border-b border-line py-[8px] last:border-b-0">
      <span className={`col-start-1 row-start-1 flex items-center gap-[8px] ${both}`}>
        {slot !== undefined ? <span aria-hidden data-line-dot className={`h-[8px] w-[8px] shrink-0 rounded-full ${seriesLook(slot).bg}`} /> : null}
        <TickerLogo symbol={signal.symbol} companyName={signal.companyName} size={36} drawn />
      </span>
      {/* The ticker keeps its whole width: a mark beside it, or the day of the move, goes to a second line first. */}
      <span className={`col-start-2 row-start-1 flex min-w-0 flex-wrap items-center gap-x-[8px] text-body font-semibold text-ink ${!named ? '' : chosen ? 'min-[375px]:self-end' : 'self-end'}`}>
        {signal.symbol}
        {signal.sample === true ? <DataMark kind="sample" /> : hourlyMark(signal)}
      </span>
      {named ? (
        <span data-row-company className={`row-start-2 ${chosen ? 'col-span-full mt-[4px] w-0 min-w-full min-[375px]:col-span-1 min-[375px]:col-start-2 min-[375px]:mt-0 min-[375px]:w-auto min-[375px]:min-w-0 min-[375px]:self-start' : 'col-start-2 min-w-0 self-start'}`}>
          {about ? <span className="block break-words text-xs text-ink-3">{about}</span> : null}
          {/* Each chosen name whose session is still open says its figures are a finished day's. */}
          {asOf ? <AsOfMark open={signal.priceFinal === false} scoredThrough={signal.scoredThrough} className="block" /> : null}
        </span>
      ) : null}
      {onRemove ? (
        <span className={`col-start-3 row-start-1 min-w-0 text-right ${both}`} data-row-price>
          <span className="block text-body font-semibold tabular-nums text-ink">{close == null ? '-' : formatListingPrice(close, signal.symbol)}</span>
          {move ? <span className={`block text-xs tabular-nums ${TONE_TEXT[move.tone]}`}>{move.text}</span> : null}
        </span>
      ) : null}
      {onRemove ? (
        // The cross stands on the card's own edge: the room round it is for the finger, inside the card's margin.
        <button type="button" title="Remove" aria-label={`Remove ${signal.symbol}`} onClick={onRemove} className={`col-start-4 row-start-1 -ml-[8px] -mr-[14px] inline-flex min-h-11 min-w-11 items-center justify-center text-ink-3 hover:text-ink ${both} ${TAP}`}>
          <X aria-hidden size={ICON.small} strokeWidth={ICON.stroke} />
        </button>
      ) : (
        <button type="button" title="Add" aria-label={`Add ${signal.symbol}`} onClick={onAdd} className={`col-start-4 row-start-1 inline-flex min-h-11 min-w-11 items-center justify-end text-sub font-medium text-blue-info hover:underline ${both} ${TAP}`}>
          Add
        </button>
      )}
    </li>
  );
}
