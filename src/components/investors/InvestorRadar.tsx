'use client';

import { Clock } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';
import { OpeningRow, PageHeader, Segmented, Sheet } from '@/components/ScreenKitForms';
import { oneOf, onOrOff, useKeptChoice } from '@/components/use-kept-choice';
import { RetryPrices } from '@/components/radar/RetryPrices';
import { Action, ListCard, Notice, PlainRow, SourceLine, Tag, TickerRow } from '@/components/ScreenKit';
import { ChartKeys, CheckDots, MoveBars, SplitBar, oneScale, percentFromStart, type LineRange } from '@/components/ScreenKitCharts';
import { SampleNote } from '@/components/SampleNote';
import { MostHeld } from '@/components/investors/MostHeld';
import { Beside, OPENED_COLUMN, useBeside, useCursorBeside } from '@/components/radar/Beside';
import { LineRoom, LinedList } from '@/components/radar/LinedList';
import { useRowCloses, type RowCloses, type RowClosesRead } from '@/components/radar/useRowCloses';
import { companyLine } from '@/lib/group-names';
import { withWeekday } from '@/lib/local-day';
import { FILING_CAVEAT, type Investor, type InvestorAction, type InvestorMove } from '@/lib/world-radar';

interface InvestorRadarProps {
  investors: Investor[];
  themesBySlug: Record<string, { name: string; emoji: string }>;
  smallCapSymbols: string[];
  /** False when no filing database is connected (Solo): the counts would be zeros that mean "not read", not "none found". */
  filingsConnected?: boolean;
  /** Plain company names by symbol: a filing writes "Applied Matls". A name not here stays as filed. */
  companies?: Record<string, string>;
  /** The industry group of each name the scan list knows: "Semiconductors". */
  groups?: Record<string, string>;
  /** The names with a stock page to open. A row for any other name opens nothing. */
  opens?: readonly string[];
}

/** What the filing says happened, in the render's words, toned up or down. */
const ACTION: Record<InvestorAction, { word: string; tone: 'up' | 'down' | 'flat' }> = {
  new: { word: 'New', tone: 'up' },
  increase: { word: 'Added', tone: 'up' },
  hold: { word: 'Held', tone: 'flat' },
  reduce: { word: 'Trimmed', tone: 'down' },
  exit: { word: 'Sold', tone: 'down' },
  sold_options: { word: 'Sold', tone: 'down' },
  listed: { word: 'Listed', tone: 'flat' },
};

/** A change since the filing before. "Held" is no change, and "listed" means there was no earlier filing to compare with. */
const isMove = (move: InvestorMove) => move.action !== 'hold' && move.action !== 'listed';
const stillHolds = (move: InvestorMove) => move.action !== 'exit' && move.action !== 'sold_options';
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** The person, where the firm does not already carry the name ("Baillie Gifford" of Baillie Gifford & Co). */
const personOf = (inv: Investor) => (inv.firm.startsWith(inv.name) ? null : inv.name);

const NOT_SHOWN: string[] = [
  'Short positions - a long position here can be one leg of a hedged pair you cannot see.',
  'Options detail beyond basic put/call disclosure - strikes, expiries and intent stay hidden.',
  'Private positions - venture stakes and non-public holdings never appear.',
  'Non-US listings - international books are invisible to 13F.',
  'Timing - filings land up to 45 days after quarter end, and positions may have changed since.',
];

/** "30 Sep 2026" and "March 2026": a day or a month written out, never 2026-09-30. Anything that is not a plain date stays as written. */
function dayWritten(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const month = m ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1] : undefined;
  return m && month ? `${Number(m[3])} ${month} ${m[1]}` : iso;
}
function monthYear(iso: string): string {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(iso);
  const month = m ? ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][Number(m[2]) - 1] : undefined;
  return m && month ? `${month} ${m[1]}` : iso;
}
/** "30 Sep", with its year only when that is not the year most of the page is about. */
const dayShort = (iso: string, year: string) => dayWritten(iso).replace(new RegExp(` ${year}$`), '');

function weightWords(pct: number): string {
  if (pct > 0 && pct < 0.1) return '<0.1%';
  return `${pct >= 10 ? Math.round(pct) : pct.toFixed(1)}%`;
}

type Names = { companies: Record<string, string>; groups: Record<string, string>; opens: readonly string[] };
const stockPage = (symbol: string, opens: readonly string[]) => (opens.includes(symbol) ? `/tickers/${encodeURIComponent(symbol)}` : undefined);

/** "18%": how far a holding was added to or trimmed. Absent where the filing cannot say (shareChangePct in lib/investor-filings.ts). */
const sizeOf = (move: InvestorMove) => (move.changePct ? `${Math.abs(move.changePct)}%` : null);
/** What was done, in the drawing's words: "Added 18%", "New, 2.1% of book", "Sold". With no size, what is held after it: "Added, now 6.1% of book". */
function didWords(move: InvestorMove): string {
  const { word } = ACTION[move.action];
  if (sizeOf(move)) return `${word} ${sizeOf(move)}`;
  return move.weightPct !== undefined && stillHolds(move) ? `${word}, ${move.action === 'new' ? '' : 'now '}${weightWords(move.weightPct)} of book` : word;
}

/** The room a price keeps while it is read, so no row grows when it arrives. */
const HELD_OPEN = '\u00a0';
/** A row's price, the day's move and its line: held open while they are read, and said once they cannot be. Nothing where the whole read failed: the page says so once. */
function priceOf(read: RowClosesRead['status'], closes: RowCloses | undefined, values: Array<number | null> | undefined, range: LineRange | null) {
  if (closes) return { value: closes.price.value, sub: closes.price.sub, subTone: closes.price.tone, spark: <LineRoom values={values} range={range} /> };
  if (read === 'failed') return {};
  const reading = read === 'reading';
  return { value: reading ? HELD_OPEN : '', sub: reading ? HELD_OPEN : 'Price not read', subTone: 'flat' as const, spark: <LineRoom values={undefined} range={range} /> };
}

/** One listed position: what the manager did with it beside what the stock does today (Moves), or how much of the book it is (Top holdings). */
function PositionRow({ move, view, smallCap, names, price }: { move: InvestorMove; view: 'moves' | 'holdings'; smallCap: boolean; names: Names; price?: ReturnType<typeof priceOf> }) {
  const weight = move.weightPct !== undefined && stillHolds(move) ? weightWords(move.weightPct) : null;
  const holding = { value: weight ?? 'Not given', sub: weight ? 'of book' : undefined };
  const extras = [
    move.action === 'sold_options' ? `Shares sold; ${move.optionsHeld ?? 'options'} still held.` : null,
    move.note ?? null,
  ].filter((line): line is string => Boolean(line));
  const shareClass = move.shareClass
    ? `${move.symbol ? `${move.symbol} is the issuer's ticker: ` : ''}this line is not common shares (OpenFIGI lists this CUSIP as ${move.shareClass}).`
    : null;
  if (!move.symbol) {
    const said = view === 'holdings' ? [holding.sub, shareClass, ...extras] : [didWords(move), shareClass, ...extras];
    return <PlainRow tall name={move.name} value={view === 'holdings' ? holding.value : undefined} second={said.filter(Boolean).join(' · ') || undefined} />;
  }
  const company = names.companies[move.symbol] ?? move.name;
  const figures =
    view === 'holdings'
      ? { company: companyLine(company, names.groups[move.symbol]), ...holding }
      : { company: `${didWords(move)} · ${company}`, ...price };
  return (
    <TickerRow
      symbol={move.symbol}
      {...figures}
      href={stockPage(move.symbol, names.opens)}
      prefetch={false}
      note={smallCap ? <Tag>Small cap</Tag> : undefined}
      below={
        shareClass || extras.length ? (
          <div className="space-y-1 text-xs text-ink-3">
            {shareClass ? <p data-testid="share-class" className="text-accent">{shareClass}</p> : null}
            {extras.map((line) => <p key={line}>{line}</p>)}
          </div>
        ) : undefined
      }
    />
  );
}

/** How long a move's bar is: a new holding and a full sale are whole bars, the rest their size. Null where the filing gives none. */
function barOf(move: InvestorMove): { value: number; text: string } | null {
  if (move.action === 'new') return { value: 100, text: 'New' };
  if (!stillHolds(move)) return { value: -100, text: 'Sold' };
  return move.changePct ? { value: move.changePct, text: `${move.changePct > 0 ? '+' : ''}${move.changePct}%` } : null;
}

const listed = (names: string[]) => new Intl.ListFormat('en-AU', { type: 'conjunction' }).format(names);
/** "A whole bar is a new holding", naming only what this filing has. With neither, the largest change fills the card and no bar is whole. */
function wholeBarWords(moves: InvestorMove[]): string | null {
  const kinds = [moves.some((move) => move.action === 'new') ? 'a new holding' : '', moves.some((move) => !stillHolds(move)) ? 'a full sale' : ''].filter(Boolean);
  return kinds.length ? `A whole bar is ${kinds.join(' or ')}.` : null;
}
/** Why a move has no bar: the count at least doubled or halved, which a share split can also do; nobody typed a size; or Lyra has none. */
function noBarReason(move: InvestorMove, typed: boolean): 'jumped' | 'typed' | 'none' {
  if (typed) return 'typed';
  const times = move.shares && move.sharesBefore ? move.shares / move.sharesBefore : null;
  return times !== null && (times >= 2 || times <= 0.5) ? 'jumped' : 'none';
}
const NO_BAR = {
  jumped: ['Its share count at least doubled or halved, which a share split can also do.', 'Their share count at least doubled or halved, which a share split can also do.'],
  typed: ['It was typed by hand with no size.', 'They were typed by hand with no size.'],
  none: ['Lyra has no size for it.', 'Lyra has no size for them.'],
} as const;

/** The moves of one filing as bars, then the same names with what each does today (explore-investors-v3.html, frame 2). */
function ManagerMoves({ inv, moves, year, smallCapSet, names }: { inv: Investor; moves: InvestorMove[]; year: string; smallCapSet: Set<string>; names: Names }) {
  // A bond or a preferred share has its issuer's ticker and not its price.
  const priced = moves.filter((move) => move.symbol && !move.shareClass).map((move) => move.symbol);
  const closes = useRowCloses(priced);
  const drawn = new Map(priced.flatMap((symbol) => (closes.rows[symbol] ? [[symbol, percentFromStart(closes.rows[symbol].line)] as const] : [])));
  const range = oneScale([...drawn.values()]);
  const named = new Map<string, number>();
  const lines = moves.map((move) => {
    // Two lines of one issuer each keep a name of their own, and a second bond of one issuer its number.
    const name = move.symbol && !named.has(move.symbol) && !move.shareClass ? move.symbol : move.name;
    const times = (named.get(name) ?? 0) + 1;
    named.set(name, times);
    return { move, name: times > 1 ? `${name} (${times})` : name, bar: barOf(move) };
  });
  const bars = lines.flatMap(({ name, bar }) => (bar ? [{ name, ...bar }] : []));
  const unsized = (['jumped', 'typed', 'none'] as const)
    .map((reason) => ({ reason, names: lines.filter(({ move, bar }) => !bar && noBarReason(move, inv.source !== 'sec') === reason).map(({ name }) => name) }))
    .filter(({ names: without }) => without.length > 0);
  const whole = wholeBarWords(moves);
  const since = inv.comparedWithPeriod ? `since ${dayShort(inv.comparedWithPeriod, year)}` : `quarter to ${dayShort(inv.periodEnd, year)}`;
  const newest = priced.map((symbol) => closes.rows[symbol]?.to ?? '').sort().at(-1);
  return (
    <>
      {bars.length > 0 ? (
        <section aria-label="Moves" className="terminal-panel rounded-panel p-4">
          <h2 className="text-body font-[650] text-ink">Moves</h2>
          <p className="pb-[8px] text-xs text-ink-3">{`Change in shares held, ${since}`}</p>
          <MoveBars words rows={bars} label="Change in shares held" />
          <div className="pt-[8px] text-xs text-ink-3">
            {whole ? <p>{whole}</p> : null}
            {unsized.map(({ reason, names: without }) => (
              <Fragment key={reason}>
                <p>{`No bar: ${listed(without)}.`}</p>
                <p>{NO_BAR[reason][without.length === 1 ? 0 : 1]}</p>
              </Fragment>
            ))}
          </div>
        </section>
      ) : null}
      <LinedList title="The names today" lines={priced.length > 0 && (closes.status !== 'failed' || drawn.size > 0)} drawn={drawn.size > 0} range={range}>
        {moves.map((move, i) => (
          <PositionRow
            key={`${move.symbol}-${move.action}-${i}`}
            move={move}
            view="moves"
            smallCap={smallCapSet.has(move.symbol)}
            names={names}
            // A bond or a preferred share has no share price to wait for.
            price={move.shareClass ? undefined : priceOf(closes.status, closes.rows[move.symbol], drawn.get(move.symbol), range)}
          />
        ))}
      </LinedList>
      {newest || closes.status === 'failed' ? (
        <p data-price-source className="text-small text-ink-3">{newest ? `Daily closes: Yahoo Finance, to ${withWeekday(newest)}` : 'The prices could not be read just now.'}</p>
      ) : null}
      {newest && closes.status === 'failed' ? <p role="status" className="text-small text-ink-3">Some prices could not be read just now.</p> : null}
      <RetryPrices again={closes.again} />
    </>
  );
}

/** What a later filing added, by name. Holdings outside this list still count in the weights. */
function LaterNames({ names }: { names: string[] }) {
  return (
    <>
      <p>Holdings added in a later filing are counted here.</p>
      <p>{names.length ? `Added: ${names.join(', ')}.` : 'None is in this list.'}</p>
    </>
  );
}

const keptShow = oneOf(['moves', 'holdings'] as const);

/** An opened manager: what it did, what it holds, then what the filing leaves out. */
function ManagerOpened({ inv, year, themesBySlug, smallCapSet, names, beside }: { inv: Investor; year: string; beside: boolean; themesBySlug: InvestorRadarProps['themesBySlug']; smallCapSet: Set<string>; names: Names }) {
  const moves = inv.moves.filter(isMove);
  const holdings = inv.moves.filter(stillHolds);
  // Kept with the page's place in history under the manager's own name, so Back from a stock's page finds it as left.
  const [view, setView] = useKeptChoice<'moves' | 'holdings'>(`investors.show.${inv.id}`, moves.length || !holdings.length ? 'moves' : 'holdings', keptShow);
  const rows = view === 'moves' ? moves : holdings;
  const sec = inv.source === 'sec';
  const filed = sec ? `filed ${dayShort(inv.filingDate, year)} for ${dayShort(inv.periodEnd, year)}` : `typed by hand for ${dayShort(inv.periodEnd, year)}`;
  return (
    <div className="space-y-3">
      <p className={`${beside ? '' : '-mt-2 '}text-sub text-ink-2`}>{[personOf(inv), inv.style, filed].filter(Boolean).join(' · ')}</p>
      {inv.comparedWithPeriod && (
        <p className="text-xs text-ink-3">
          A quarter is missing from our records: the changes shown are against the filing for the period ended {dayWritten(inv.comparedWithPeriod)}, not the quarter before.
        </p>
      )}
      {sec && inv.addedLater?.map(({ filingDate, url, counted }) => (
        <div key={url} data-testid="added-later" className="text-xs text-ink-3">
          {counted ? <LaterNames names={inv.moves.filter(({ filedLater }) => filedLater?.url === url).map(({ name }) => name)} /> : <p>Holdings added in a later filing are not shown here.</p>}
          <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center text-blue-info underline underline-offset-2">
            {`Filed ${dayWritten(filingDate)} (opens EDGAR)`}
          </a>
        </div>
      ))}
      {sec && Date.now() - new Date(`${inv.periodEnd}T00:00:00Z`).getTime() > 135 * 86_400_000 && (
        <p className="text-xs text-accent">Last filed {dayWritten(inv.filingDate)}. This is the newest 13F we have, not a current picture.</p>
      )}
      <Segmented label="Show" value={view} onChange={setView} options={[{ value: 'moves', label: 'Moves' }, { value: 'holdings', label: 'Top holdings' }]} />
      {rows.length > 0 && view === 'moves' ? (
        <ManagerMoves inv={inv} moves={moves} year={year} smallCapSet={smallCapSet} names={names} />
      ) : rows.length > 0 ? (
        <ListCard label="Top holdings" foot={sec ? ['Of book means of the US shares in this filing.'] : undefined}>
          {rows.map((move, i) => <PositionRow key={`${move.symbol}-${move.action}-${i}`} move={move} view={view} smallCap={smallCapSet.has(move.symbol)} names={names} />)}
        </ListCard>
      ) : inv.moves.length === 0 ? (
        <Notice headline="No positions listed" lines={['This filing listed no positions to show.']} />
      ) : view === 'holdings' ? (
        <Notice headline="No holdings listed" lines={['Every position listed here was sold.']} />
      ) : inv.moves.every((move) => move.action === 'listed') ? (
        <Notice headline="Nothing to compare with yet" lines={['Lyra has read one filing for this manager, so it cannot say what changed.']} />
      ) : (
        <Notice headline="No moves this quarter" lines={['Its largest holdings barely changed.']} />
      )}
      <ListCard label="About this filing">
        <OpeningRow name="What a 13F does not show">
          <p>A 13F lists US shares held at quarter end.</p>
          <p>It leaves out short positions, cash, most bonds and most non-US shares.</p>
          <p>Options are listed apart and not counted in any weight here.</p>
          {sec ? <p>Of book means of the US shares in this filing.</p> : null}
        </OpeningRow>
        {inv.options && inv.options.length > 0 ? (
          <OpeningRow name="Option lines - not counted in any weight">
            {inv.options
              .slice(0, 5)
              .map((o) => `${o.symbol || o.name} ${o.kind}s over shares worth ${o.pctOfSharesBook.toFixed(1)}% of the share book`)
              .join('; ')}
            . A 13F lists the value of the shares the options cover, not what the options cost, and not whether they hedge shares held.
          </OpeningRow>
        ) : null}
        <OpeningRow name="How it invests">
          <p>{inv.strategy}</p>
          {inv.themes.length > 0 ? <p className="mt-2">Known for {inv.themes.map((slug) => themesBySlug[slug]?.name ?? slug).join(', ')}.</p> : null}
        </OpeningRow>
      </ListCard>
      {sec && inv.filingUrl ? (
        <a href={inv.filingUrl} target="_blank" rel="noopener noreferrer" data-testid="filing-link" className="-my-2 inline-flex min-h-[44px] items-center text-xs text-blue-info underline underline-offset-2">
          read from the SEC filing (opens EDGAR)
        </a>
      ) : null}
      <SourceLine words={!sec ? `Typed by hand, ${monthYear(inv.periodEnd)}` : `SEC ${inv.filingType}, filed ${dayShort(inv.filingDate, year)}${inv.filingUrl ? '' : ', read from the SEC filing'}`} />
    </div>
  );
}

/** "3" over "moves", or "15" over "listed" when there was no earlier filing to compare with. */
function movesCount(inv: Investor): [count: string, of: string] {
  if (!inv.moves.length) return ['None', 'listed'];
  if (inv.moves.every((move) => move.action === 'listed')) return [String(inv.moves.length), 'listed'];
  const moved = inv.moves.filter(isMove).length;
  return [String(moved), moved === 1 ? 'move' : 'moves'];
}

/** A manager's quarter as one small bar: how many names it bought or added to, against how many it trimmed or sold. */
function QuarterBar({ inv }: { inv: Investor }) {
  const moved = inv.moves.filter(isMove);
  const up = moved.filter((move) => ACTION[move.action].tone === 'up').length;
  const down = moved.length - up;
  return (
    <span data-quarter-bar className="block w-[64px] shrink-0">
      <SplitBar label={`${up} bought or added, ${down} trimmed or sold`} parts={[{ name: 'up', share: up, tone: 'positive' }, { name: 'down', share: down, tone: 'negative' }]} />
    </span>
  );
}

/** The manager open is kept in the address, so a reload keeps it. Nothing is added to the history: the list never left the screen. */
function keepInAddress(manager: string | null) {
  const query = new URLSearchParams(window.location.search);
  if (manager) query.set('manager', manager);
  else query.delete('manager');
  const words = query.toString();
  window.history.replaceState(null, '', `/investors${words ? `?${words}` : ''}`);
}

/**
 * What the managers did with a name several hold, as one short line under "5 of 8". A sale comes first: the count
 * leaves out a manager that sold, and the line says one did.
 */
function whatTheyDid(symbol: string, investors: Investor[]): string | undefined {
  const did = (...actions: InvestorAction[]) => investors.filter((inv) => inv.moves.some((move) => move.symbol === symbol && actions.includes(move.action))).length;
  const sold = did('exit', 'sold_options');
  if (sold) return `${sold} sold`;
  const counts = [{ n: did('increase'), word: 'added' }, { n: did('new'), word: 'new' }, { n: did('reduce'), word: 'trimmed' }];
  const most = Math.max(...counts.map(({ n }) => n));
  // A tie says both sides: one that added and one that trimmed is not "1 added".
  return most ? counts.filter(({ n }) => n === most).map(({ n, word }) => `${n} ${word}`).join(', ') : undefined;
}

/** How many of each manager's holdings the job stores: TOP_POSITIONS in workers/investor_filings/parse.py. */
const HOLDINGS_READ = 15;

/** Managers shown before "Show all". */
const MANAGERS_TOP = 5;
const keptView = oneOf(['manager', 'shared'] as const);

/**
 * Investor Radar - what tracked elite managers disclosed in their latest filings.
 * The point of this page is the overlap between disciplined money and small caps:
 * a manager with a real research budget showing up in a small name is the signal.
 * All filing data is delayed and incomplete - research context, never copy-trading.
 */
export function InvestorRadar({ investors, themesBySlug, smallCapSymbols, filingsConnected = true, companies = {}, groups = {}, opens = [] }: InvestorRadarProps) {
  // Kept with the page's place in history, so Back from a stock's page finds the list as it was left. The manager
  // open is in the address already: writing it there clears the entry, and the choices are put back on the next draw.
  const [view, setView] = useKeptChoice<'manager' | 'shared'>('investors.view', 'manager', keptView);
  const [allManagers, setAllManagers] = useKeptChoice('investors.all', false, onOrOff);
  const [opened, setOpened] = useState<string | null>(null);
  useEffect(() => setOpened(new URLSearchParams(window.location.search).get('manager')), []);
  const open = (id: string | null) => {
    setOpened(id);
    keepInAddress(id);
  };
  const openInv = investors.find((inv) => inv.id === opened) ?? null;
  // On a laptop a manager opens beside the list. On a phone it is a sheet over it.
  const beside = useBeside('sheet');
  const managers = allManagers ? investors : investors.slice(0, MANAGERS_TOP);
  const column = beside && view === 'manager' ? openInv : null;
  const cursor = useCursorBeside(beside, column?.id, managers.map((inv) => inv.id));
  const smallCapSet = new Set(smallCapSymbols);
  // Hand-typed managers keep the "entered by hand" warning; a manager read from the SEC filing does not need it.
  const handTyped = investors.some((inv) => inv.source !== 'sec');

  // The tiles count official filings only: a position typed by hand is not a filing.
  const official = investors.filter((inv) => inv.source === 'sec');
  const newPositions = official.reduce(
    (acc, inv) => acc + inv.moves.filter((m) => m.action === 'new').length,
    0,
  );
  const smallCapMoves = official.reduce(
    (acc, inv) => acc + inv.moves.filter((m) => smallCapSet.has(m.symbol)).length,
    0,
  );

  // Filings are compared only within one quarter: the newest quarter most managers' read filings share.
  // Hand-typed managers and filings for another quarter never count towards "N of M".
  const read = investors.filter((inv) => inv.source === 'sec');
  const quarterCounts = new Map<string, number>();
  for (const inv of read) quarterCounts.set(inv.periodEnd, (quarterCounts.get(inv.periodEnd) ?? 0) + 1);
  const quarter = [...quarterCounts.entries()].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0]?.[0] ?? null;
  const sameQuarter = read.filter((inv) => inv.periodEnd === quarter);
  // The comparison uses SEC filings alone. The list also includes the hand-entered managers,
  // including any that only appear after "Show all". Its heading must work for every row.
  const mixedPeriods = new Set(investors.map((inv) => inv.periodEnd)).size > 1;
  const olderCount = read.length - sameQuarter.length;
  const withPositions = sameQuarter.filter((inv) => inv.moves.some((m) => m.symbol)).length;

  // The year most of the page is about: a date in it is written without its year.
  const year = (quarter ?? investors.map((inv) => inv.periodEnd).sort().at(-1) ?? '').slice(0, 4);
  const names = { companies, groups, opens };

  // Held means still held: a manager that sold a name does not count as holding it.
  const holdersBySymbol = new Map<string, Set<string>>();
  for (const inv of sameQuarter) {
    for (const move of inv.moves) {
      if (!move.symbol || !stillHolds(move)) continue;
      const holders = holdersBySymbol.get(move.symbol) ?? new Set<string>();
      holders.add(inv.id);
      holdersBySymbol.set(move.symbol, holders);
    }
  }
  const convergence = [...holdersBySymbol.entries()]
    .filter(([, holders]) => holders.size >= 2)
    .map(([symbol, holders]) => ({ symbol, count: holders.size, name: companies[symbol] ?? sameQuarter.flatMap((inv) => inv.moves).find((m) => m.symbol === symbol)?.name ?? '', did: whatTheyDid(symbol, sameQuarter) }))
    .sort((a, b) => b.count - a.count || a.symbol.localeCompare(b.symbol));
  // Asked for when the list is on screen, and never for the managers' own.
  const closes = useRowCloses(view === 'shared' ? convergence.map(({ symbol }) => symbol) : []);
  const drawn = new Map(convergence.flatMap(({ symbol }) => (closes.rows[symbol] ? [[symbol, percentFromStart(closes.rows[symbol].line)] as const] : [])));
  const range = oneScale([...drawn.values()]);
  const newest = convergence.map(({ symbol }) => closes.rows[symbol]?.to ?? '').sort().at(-1);
  const openedView = openInv ? <ManagerOpened key={openInv.id} inv={openInv} year={year} themesBySlug={themesBySlug} smallCapSet={smallCapSet} names={names} beside={beside} /> : null;

  return (
    <Beside
      opened={
        column ? (
          <section ref={cursor.column} tabIndex={-1} aria-label={`${column.firm} opened`} className={`${OPENED_COLUMN} space-y-3`}>
            <PageHeader title={column.firm} onBack={() => open(null)} />
            {openedView}
          </section>
        ) : null
      }
    >
      {/* The finding leads; the notices that qualify it and the two views follow. Nothing is drawn with no shared name. */}
      <MostHeld shared={convergence} managers={withPositions} holdingsRead={HOLDINGS_READ} quarter={quarter ? dayWritten(quarter) : null} />
      {handTyped && (
        <SampleNote label="Written summaries, not a live feed">
          {official.length ? 'Some positions, weights and notes were entered by hand.' : 'Positions, weights and notes were entered by hand.'} Check each manager’s dates and the original filing.
        </SampleNote>
      )}

      <Notice kind="caution" icon={Clock} headline="Filings run up to 45 days late" lines={['Each shows a quarter end, not today.']} />

      {!filingsConnected ? (
        <Notice kind="caution" headline="Solo does not read filings" lines={['The managers below are typed by hand, so there are no filing counts to show.']} />
      ) : null}

      <Segmented label="View filings" value={view} onChange={setView}
        options={[{ value: 'manager', label: 'Managers' }, { value: 'shared', label: 'Held by several' }]} />
      <div ref={cursor.list} hidden={view !== 'manager'} className="space-y-3">
        <section aria-label="Managers" className="terminal-panel rounded-panel px-4">
          <h2 className="pt-[12px] text-body font-[650] text-ink">Managers</h2>
          {mixedPeriods ? <p className="text-xs text-ink-3">Latest change for each manager</p>
            : quarter ? <p className="text-xs text-ink-3">{`What changed in the quarter to ${dayWritten(quarter)}`}</p> : null}
          {investors.some((inv) => inv.moves.some(isMove)) ? (
            <div className="pb-[4px] pt-[8px]">
              <ChartKeys label="What the bars mean" keys={[{ name: 'Bought or added', slot: 'positive' }, { name: 'Trimmed or sold', slot: 'negative' }]} />
            </div>
          ) : null}
          <ul>
            {managers.map((inv) => (
              <li className="border-b border-line last:border-b-0" key={inv.id}>
                <button
                  type="button"
                  data-name-row="first"
                  aria-current={column?.id === inv.id ? 'true' : undefined}
                  onClick={() => open(inv.id)}
                  className={`-mx-4 flex min-h-[52px] w-[calc(100%+32px)] items-center gap-3 px-4 py-2 text-left transition ${column?.id === inv.id ? 'bg-blue-tint' : 'hover:bg-well'}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-semibold text-ink">{inv.firm}</span>
                    <span className="block text-xs text-ink-3">
                      {inv.style ? <span>{inv.style}</span> : null}
                      {inv.style && personOf(inv) ? ' · ' : null}
                      {personOf(inv) ? <span>{personOf(inv)}</span> : null}
                    </span>
                    {inv.source !== 'sec' ? <span className="block text-xs text-ink-3">Entered by hand, {monthYear(inv.periodEnd)}</span> : null}
                    {inv.source === 'sec' && quarter && inv.periodEnd < quarter ? (
                      <span data-testid="old-filing" className="block text-xs font-semibold text-accent">Earlier than the comparison quarter ending {dayWritten(quarter)}</span>
                    ) : null}
                  </span>
                  <QuarterBar inv={inv} />
                  <span className="min-w-[44px] shrink-0 text-right text-body font-semibold tabular-nums text-ink">
                    {movesCount(inv)[0]} <span className="block text-xs font-normal text-ink-3">{movesCount(inv)[1]}</span>
                    {/* Show every period end when there is no common reporting date. */}
                    {inv.comparedWithPeriod ? <span className="block whitespace-nowrap text-xs font-normal text-ink-3">since {dayShort(inv.comparedWithPeriod, year)}</span> : null}
                    {mixedPeriods ? <span className="block text-xs font-normal text-ink-3">to {dayWritten(inv.periodEnd)}</span> : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <p className="border-t border-line pb-[12px] pt-[6px] text-small leading-[1.4] text-ink-3">Moves are changes in a manager&apos;s largest holdings since its filing before.</p>
        </section>
        {!allManagers && investors.length > MANAGERS_TOP && (
          <Action quiet wide onClick={() => setAllManagers(true)}>
            Show all {investors.length}
          </Action>
        )}
        <Sheet open={Boolean(openInv) && !beside} title={openInv?.firm ?? ''} onClose={() => open(null)}>
          {openedView}
        </Sheet>
      </div>

      <div hidden={view !== 'shared'} className="space-y-3">
        {read.length === 0 ? (
          <Notice headline="No filings read yet" lines={['Every manager here is entered by hand, so there is nothing to compare.']} />
        ) : sameQuarter.length < 2 ? (
          <Notice headline="Not enough filings to compare" lines={[`Only ${sameQuarter.length} filing for the quarter to ${dayWritten(quarter as string)} has been read.`]} />
        ) : convergence.length > 0 ? (
          <>
            <LinedList
              title="Held by several"
              lines={closes.status !== 'failed' || drawn.size > 0}
              drawn={drawn.size > 0}
              range={range}
              head={<p className="text-xs text-ink-3">{`Counts each manager's ${HOLDINGS_READ} largest holdings only${quarter ? `, for the quarter to ${dayWritten(quarter)}` : ''}.`}</p>}
            >
              {convergence.map(({ symbol, count, name, did }) => {
                return (
                  <TickerRow
                    key={symbol}
                    symbol={symbol}
                    company={companyLine(name, groups[symbol])}
                    {...priceOf(view === 'shared' ? closes.status : 'reading', closes.rows[symbol], drawn.get(symbol), range)}
                    href={stockPage(symbol, opens)}
                    prefetch={false}
                    below={
                      <p className="flex flex-wrap items-center gap-x-[8px] gap-y-[4px] text-xs text-ink-2">
                        <CheckDots quiet passed={count} total={withPositions} />
                        <span>{`${count} of ${withPositions}`}</span>
                        {did ? <span>{did}</span> : null}
                      </p>
                    }
                  />
                );
              })}
            </LinedList>
            {newest || closes.status === 'failed' ? (
              <p data-price-source className="text-small text-ink-3">{newest ? `Daily closes: Yahoo Finance, to ${withWeekday(newest)}` : 'The prices could not be read just now.'}</p>
            ) : null}
            {newest && closes.status === 'failed' ? <p role="status" className="text-small text-ink-3">Some prices could not be read just now.</p> : null}
            <RetryPrices again={closes.again} />
          </>
        ) : withPositions < 2 ? (
          <Notice headline="Not enough positions read" lines={['Fewer than two of these filings listed any positions.']} />
        ) : (
          <Notice headline="No overlap this quarter" lines={[`No name is in the top ${HOLDINGS_READ} of more than one tracked manager.`]} />
        )}
        <ListCard label="About this count">
          <OpeningRow name="How this is counted">
            {quarter ? <p>Quarter to {dayWritten(quarter)}</p> : null}
            <p>{sameQuarter.length} of {investors.length} filings read.</p>
            {olderCount > 0 && <p>{olderCount} {olderCount === 1 ? 'manager is' : 'managers are'} on a different quarter and left out.</p>}
            <p>A manager that sold all its shares is not counted.</p>
          </OpeningRow>
        </ListCard>
      </div>

      <ListCard label="About these filings">
        {filingsConnected ? (
          <OpeningRow name="What Lyra read">
            <p data-testid="filing-counts">
              {[`${plural(official.length, 'filing')} read`, plural(newPositions, 'new position'), `${plural(smallCapMoves, 'small cap')} held`].join(' · ')}
            </p>
            <p className="mt-2">
              <strong>Small caps held</strong> counts reported positions, so it reads 0 when no tracked book holds a small cap this quarter.
            </p>
          </OpeningRow>
        ) : null}
        <OpeningRow name="What 13F does not show">
          <p>{FILING_CAVEAT}</p>
          <ul className="mt-2 list-disc space-y-1 pl-4 marker:text-ink-3">
            {NOT_SHOWN.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </OpeningRow>
      </ListCard>

      {/* The screen's own words, as explore-investors.html ends: the source, then How it works. */}
      <SourceLine words={official.length > 0 ? `SEC 13F filings, newest filed ${dayShort(official.map((inv) => inv.filingDate).sort().at(-1)!, year)}` : 'Typed by hand from 13F filings'} />
    </Beside>
  );
}
