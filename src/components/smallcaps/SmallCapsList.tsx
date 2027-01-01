'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { CircleAlert, RotateCw, Search } from 'lucide-react';
import { Action, EmptyState, HeadlineFigure, ICON, Notice, SourceLine, TickerRow } from '@/components/ScreenKit';
import { AgainstIndexChart, ChartKeys, ThemeMap, oneScale, percentFromStart, type LineRange, type ThemeBlock } from '@/components/ScreenKitCharts';
import { Chips, PageHeader, Segmented } from '@/components/ScreenKitForms';
import { SKELETON } from '@/components/phone/Figure';
import { LineRoom, LinedList } from '@/components/radar/LinedList';
import { footDay } from '@/components/radar/OpenedPrice';
import type { RowCloses } from '@/components/radar/useRowCloses';
import { LEAST_FOR_A_LINE, averageLine, averageMove, indexMove, smallCapsDay, type ClosesByName, type SmallCapsDay } from '@/components/smallcaps/day';
import { PRICE_RISK } from '@/components/smallcaps/price-risk';
import { useSmallCapCloses, useSp500 } from '@/components/smallcaps/useSmallCapCloses';
import { withWeekday } from '@/lib/local-day';
import type { IndexSeries } from '@/lib/portfolio-frame';
import { PRICE_RANGES, type PriceRange } from '@/lib/price-range';
import { RESEARCH_AS_OF, RESEARCH_MONTH } from '@/lib/research-as-of';
import type { SmallCapRow, SmallCapTheme } from '@/lib/small-caps-view';
import { formatMove, moveSide } from '@/lib/updates/flat-band';

/**
 * Small companies (/small-caps), drawn to explore-small-caps-v3.html: how they did on their newest finished day, a map
 * of the themes, then the names with their price, move and 30-day line. A box on the map chooses its theme. A row opens
 * the name at /small-caps/<symbol>. The research engine decides every score; this list only orders and filters.
 */

const TOP = 5;
const ALL = 'all';
const SEVERAL = 'several';
const SEVERAL_LABEL = 'Several signals';

type Order = 'move' | 'rank';
const ORDERS: { value: Order; label: string }[] = [
  { value: 'move', label: "Day's move" },
  { value: 'rank', label: 'Research rank' },
];

/** The ranges the drawing gives a theme's line. */
const RANGES = PRICE_RANGES.filter((range) => range.value !== '3M');

/** This page's own words for four themes: a map's smallest box has room for about ten letters, and a box, its chip and its rows say one word. */
const SHORT_NAME: Record<string, string> = { 'agi-infrastructure': 'AI', semiconductors: 'Chips', 'critical-minerals': 'Minerals', cybersecurity: 'Cyber' };

/** Keeps a line of figures open while it is read, so nothing moves when it arrives. */
const HELD_OPEN = '\u00a0';

const nameCount = (count: number) => `${count === 0 ? 'no' : count} ${count === 1 ? 'name' : 'names'}`;

/** What is chosen is kept in the address, so Back from a name returns to the same list. Nothing is added to the history. */
function keepInAddress(theme: string, order: Order, all: boolean) {
  const query = new URLSearchParams();
  if (theme !== ALL) query.set('theme', theme);
  if (order !== 'move') query.set('by', order);
  if (all) query.set('all', '1');
  const words = query.toString();
  window.history.replaceState(null, '', `/small-caps${words ? `?${words}` : ''}`);
}

/** How all of them did on the day, over the map of their themes. Without `day` the closes are still being read. */
function DayCard({ rows, themes, day, closes, index, onChoose }: { closes: ClosesByName; rows: SmallCapRow[]; themes: SmallCapTheme[]; day: SmallCapsDay | null; index: IndexSeries | null; onChoose: (theme: string) => void }) {
  if (!day) {
    return (
      <section aria-label="The day, by theme" aria-busy className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
        <span className="sr-only">Reading the prices</span>
        <HeadlineFigure label={`${rows.length} small companies`} value={HELD_OPEN} change={HELD_OPEN} note={HELD_OPEN} />
        <span aria-hidden data-skeleton className={`block h-[340px] ${SKELETON}`} />
      </section>
    );
  }
  const read = Object.keys(day.moves).length;
  const unmatched = Object.entries(closes).some(([symbol, { points }]) =>
    day.moves[symbol] === undefined && points.some((point) => point.date === day.day));
  const theirs = indexMove(index, day.day);
  const blocks: ThemeBlock[] = themes.flatMap((theme) => {
    const names = rows.filter((row) => row.theme === theme.slug).map((row) => row.symbol);
    if (!names.length) return [];
    const average = averageMove(names, day);
    return [{ name: theme.label, weight: names.length, move: average?.move ?? 0, text: average ? formatMove(average.move) : 'Not read', onPress: () => onChoose(theme.slug) }];
  });
  const missing = rows.length - read;
  return (
    <section aria-label="The day, by theme" className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
      <HeadlineFigure
        label={`${read} small ${read === 1 ? 'company' : 'companies'}, ${withWeekday(day.day)}`}
        value={formatMove(day.typical)}
        valueTone={moveSide(day.typical)}
        change={`${day.up} up · ${day.down} down · ${day.flat} flat`}
        note={`The typical (middle) move${theirs === null ? '' : ` · S&P 500 ${formatMove(theirs)}`}`}
      />
      <div>
        <h2 className="text-body font-[650] text-ink">By theme</h2>
        <p className="text-xs text-ink-3">A bigger block holds more names, and colour is their average move</p>
      </div>
      <ThemeMap tall label="Themes" blocks={blocks} />
      {missing > 0 ? <p className="text-xs text-ink-3">{missing} of {rows.length} {unmatched ? 'had no comparable move for that day.' : 'had no close to read for that day.'}</p> : null}
    </section>
  );
}

/** One theme on the day, over the plain average of its names against the S&P 500. */
function ThemeCard({ label, symbols, closes, day, index }: { label: string; symbols: string[]; closes: ClosesByName; day: SmallCapsDay; index: IndexSeries | null }) {
  const [range, setRange] = useState<PriceRange>('1M');
  const average = averageMove(symbols, day);
  const chosen = RANGES.find((option) => option.value === range) ?? RANGES[0]!;
  // Under five names with closes one company is most of the line, so there is no line and no range to choose.
  const enough = symbols.filter((symbol) => closes[symbol]).length >= LEAST_FOR_A_LINE;
  const line = enough ? averageLine(symbols, closes, index, day.day, chosen.days) : null;
  const newest = line?.dates.at(-1);
  const own = line?.own.at(-1);
  const theirs = line?.index?.at(-1) ?? null;
  return (
    <section aria-label={`${label}, the day`} className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
      {average ? (
        <HeadlineFigure
          label={`${label}, ${withWeekday(day.day)}`}
          value={formatMove(average.move)}
          valueTone={moveSide(average.move)}
          change={`${average.up} of ${average.read} up`}
          note={`Average move${average.read < symbols.length ? ` of the ${average.read} with comparable closes, from ${nameCount(symbols.length)}` : ''}`}
        />
      ) : (
        <Notice kind="trouble" headline="Data unavailable" lines={[`No daily moves to compare for ${withWeekday(day.day)}.`]} />
      )}
      {enough ? (
        <>
          <Segmented label="Range" value={range} onChange={setRange} options={RANGES.map(({ value, label: words }) => ({ value, label: words }))} />
          {line && newest && own !== undefined ? (
            <>
              <AgainstIndexChart
                wash={false}
                own={line.own}
                index={line.index}
                days={[line.dates[0]!, line.dates[Math.floor((line.dates.length - 1) / 2)]!, newest].map((date) => footDay(date, newest))}
                label={`The average of ${line.names} ${label} names over ${chosen.words}: ${formatMove(own)}${theirs === null ? '' : `, against ${formatMove(theirs)} for the S&P 500`}`}
              />
              <ChartKeys
                label="Lines on the chart"
                keys={[
                  { name: `${label}, average of ${line.names}`, value: formatMove(own), slot: 'own' },
                  ...(theirs === null ? [] : [{ name: 'S&P 500', value: formatMove(theirs), slot: 'index' as const }]),
                ]}
              />
              {/* A line from before the names were chosen is not a record of the choice. */}
              {line.dates[0]!.slice(0, 7) < RESEARCH_MONTH ? (
                <div data-known-already className="text-xs text-ink-3">
                  <p>This research was written in {RESEARCH_AS_OF}.</p>
                  <p>The line before then was already known.</p>
                </div>
              ) : null}
            </>
          ) : (
            <p className="flex min-h-[136px] items-center text-sub text-ink-2">Too few of these names have closes this far back.</p>
          )}
        </>
      ) : null}
    </section>
  );
}

/** One name: its last close with that day's move, and its last 30 days. One with no close says so in their place. */
function NameRow({ row, theme, closes, reading, values, range, lines }: { row: SmallCapRow; theme?: string; closes?: RowCloses; reading: boolean; values?: Array<number | null>; range: LineRange | null; lines: boolean }) {
  return (
    <TickerRow
      symbol={row.symbol}
      company={theme ? `${row.name} · ${theme}` : row.name}
      value={closes?.price.value ?? (reading ? HELD_OPEN : '')}
      sub={closes ? closes.price.sub : reading ? HELD_OPEN : 'Price not read'}
      subTone={closes?.price.tone ?? 'flat'}
      spark={lines ? <LineRoom values={values} range={range} /> : undefined}
      href={`/small-caps/${row.symbol}`}
      prefetch={false}
    />
  );
}

export function SmallCapsList({ rows, themes: given, failed = false, fundNote, scan }: { rows: SmallCapRow[]; themes: SmallCapTheme[]; failed?: boolean; fundNote?: string; scan?: string }) {
  const router = useRouter();
  const themes = given.map((theme) => ({ ...theme, label: SHORT_NAME[theme.slug] ?? theme.label }));
  const params = useSearchParams();
  const [picked, setPicked] = useState(params?.get('theme') ?? ALL);
  const [order, setOrder] = useState<Order>(params?.get('by') === 'rank' ? 'rank' : 'move');
  const [open, setOpen] = useState(params?.get('all') === '1');
  const { status, closes, rows: priced, again } = useSmallCapCloses(rows.map((row) => row.symbol));
  const index = useSp500();
  // A box on the map goes away once its theme is chosen, and so do the chips on every theme. The cursor goes to what
  // took their place: the chosen chip, or the first box.
  const page = useRef<HTMLDivElement>(null);
  const chose = useRef(false);
  useEffect(() => {
    if (!chose.current) return;
    chose.current = false;
    (page.current?.querySelector<HTMLElement>('button[aria-pressed="true"]') ?? page.current?.querySelector<HTMLElement>('[data-theme-block] button'))?.focus();
  }, [picked]);
  // The button goes away while it reads, so focus moves to the page: a keyboard is not sent back to the top.
  const readPrices = () => {
    page.current?.focus({ preventScroll: true });
    again?.();
  };

  if (failed) {
    return (
      <div data-follows-text className="space-y-3 pb-28 xl:pb-6">
        <PageHeader title="Small companies" sub="Small companies, by theme" backHref="/" />
        <Notice kind="trouble" icon={CircleAlert} headline="Data unavailable" lines={['Lyra could not read the small company research.', 'Nothing is shown in its place.']} />
        <Action quiet wide onClick={() => router.refresh()}>
          <RotateCw aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0" />
          Try again
        </Action>
      </div>
    );
  }

  // A theme in the address that the research does not have is every theme.
  const choice = picked === SEVERAL || themes.some((theme) => theme.slug === picked) ? picked : ALL;
  const choose = (next: string) => {
    chose.current = true;
    setPicked(next);
    setOpen(false);
    keepInAddress(next, order, false);
  };
  const orderBy = (next: Order) => {
    setOrder(next);
    keepInAddress(choice, next, open);
  };
  const showAll = () => {
    setOpen(true);
    keepInAddress(choice, order, true);
  };

  const themeLabel = new Map(themes.map((theme) => [theme.slug, theme.label]));
  const chosen = choice === SEVERAL ? SEVERAL_LABEL : themeLabel.get(choice);
  const inChoice = choice === ALL ? rows : choice === SEVERAL ? rows.filter((row) => row.several) : rows.filter((row) => row.theme === choice);
  const day = smallCapsDay(closes);
  const reading = status === 'reading';
  // A single price is still worth showing even when no company has two closes for a move.
  const hasPrices = Object.keys(priced).length > 0;
  const unread = status === 'failed' || (status === 'read' && !day);
  // The order is chosen on the whole list. One theme's names are always the biggest movers first, while prices are read.
  const byMove = !unread && (choice !== ALL || order === 'move');
  const size = (row: SmallCapRow) => (day && day.moves[row.symbol] !== undefined ? Math.abs(day.moves[row.symbol]!) : -1);
  // A name with no move that day comes after the ones with one, in the research's order.
  const shown = byMove ? [...inChoice].sort((a, b) => size(b) - size(a)) : inChoice;
  const visible = open ? shown : shown.slice(0, TOP);
  // Every line on the list shares one scale, so a longer rise is drawn taller.
  const drawn = new Map(visible.flatMap(({ symbol }) => (priced[symbol] ? [[symbol, percentFromStart(priced[symbol]!.line)] as const] : [])));
  const range = oneScale([...drawn.values()]);
  const themeCount = new Set(rows.map((row) => row.theme)).size;
  const options = [{ value: ALL, label: 'All themes' }, ...themes.map((theme) => ({ value: theme.slug, label: theme.label })), { value: SEVERAL, label: SEVERAL_LABEL }];
  const title = choice === SEVERAL ? 'Names with several signals' : chosen ? `Names in ${chosen}` : byMove ? 'Moving most' : 'Research rank';
  const card =
    unread || choice === SEVERAL ? null : choice === ALL ? (
      <DayCard rows={rows} themes={themes} day={day} closes={closes} index={index} onChoose={choose} />
    ) : day ? (
      <ThemeCard key={choice} label={chosen!} symbols={inChoice.map((row) => row.symbol)} closes={closes} day={day} index={index} />
    ) : (
      <section aria-busy aria-label={`${chosen}, the day`} className="terminal-panel rounded-panel p-[16px]">
        <span className="sr-only">Reading the prices</span>
        <span aria-hidden data-skeleton className={`block h-[96px] ${SKELETON}`} />
      </section>
    );

  return (
    <div ref={page} tabIndex={-1} data-follows-text className="space-y-3 pb-28 outline-none xl:pb-6">
      <PageHeader title="Small companies" sub={chosen ? `${chosen} · ${nameCount(inChoice.length)}` : `${nameCount(rows.length)} in ${themeCount} ${themeCount === 1 ? 'theme' : 'themes'}`} backHref="/" />
      {fundNote ? <Notice kind="caution" headline={fundNote} lines={['Fund backing may be missing from the names below.']} /> : null}
      {unread && hasPrices ? (
        <Notice kind="caution" icon={CircleAlert} headline="No daily moves to compare" lines={['Each move needs the close for that day and the previous trading day.']} />
      ) : unread ? (
        <Notice kind="caution" icon={CircleAlert} headline="Prices could not be read just now" lines={['The list is in research order, without prices.']} />
      ) : null}
      {again ? <Action quiet wide onClick={readPrices}>Try again{' '}<span className="sr-only">to read the prices</span></Action> : null}
      {/* On every theme the map's boxes are the choices. The chips are for a theme already chosen, and for a map with no prices. */}
      {choice !== ALL || unread ? <Chips label="Theme" value={choice} onChange={choose} options={options} oneRow /> : null}
      {inChoice.length === 0 ? (
        <section className="terminal-panel rounded-panel">
          <EmptyState
            icon={Search}
            group="research"
            line={choice === SEVERAL ? 'No names with several signals yet' : `No names in ${chosen ?? 'any theme'} yet`}
            action={
              choice === ALL ? undefined : (
                <Action quiet onClick={() => choose(ALL)}>
                  Show all themes
                </Action>
              )
            }
          />
        </section>
      ) : (
        <>
          <div className={card ? 'space-y-3 xl:grid xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-4 xl:space-y-0' : 'space-y-3'}>
            {card}
            <div className="space-y-3">
              <LinedList
                title={title}
                label="Small companies"
                lines={!unread}
                drawn={drawn.size > 0}
                range={range}
                head={
                  choice === ALL ? (
                    <div className="grid gap-[8px]">
                      {unread ? null : <Segmented label="Order" value={order} onChange={orderBy} options={ORDERS} />}
                      {byMove ? null : (
                        <div className="text-xs text-ink-3">
                          <p>{`Written research to ${RESEARCH_AS_OF}.`}</p>
                          <p>{scan ? `Only the price part of a score is from ${scan}.` : "Scores are research scores, not today's scan."}</p>
                        </div>
                      )}
                    </div>
                  ) : undefined
                }
              >
                {reading && byMove
                  ? visible.map((row) => (
                      <li key={row.symbol} data-row-reading className="flex h-[69px] items-center border-b border-line last:border-b-0">
                        <span aria-hidden data-skeleton className={`block h-[44px] w-full ${SKELETON}`} />
                      </li>
                    ))
                  : visible.map((row) => (
                      <NameRow
                        key={row.symbol}
                        row={row}
                        theme={choice === ALL || choice === SEVERAL ? themeLabel.get(row.theme) : undefined}
                        closes={priced[row.symbol]}
                        reading={reading}
                        values={drawn.get(row.symbol)}
                        range={range}
                        lines={!unread}
                      />
                    ))}
              </LinedList>
              {!open && shown.length > TOP ? (
                <Action quiet wide onClick={showAll}>
                  Show all {shown.length}
                </Action>
              ) : null}
            </div>
          </div>
          {unread ? null : (
            <div data-price-risk className="text-small text-ink-3">
              {PRICE_RISK.map((sentence) => (
                <p key={sentence}>{sentence}</p>
              ))}
            </div>
          )}
          <SourceLine words={[...(hasPrices ? ['Prices: Yahoo Finance'] : []), `Lyra research, written ${RESEARCH_AS_OF}`].join(' · ')} />
        </>
      )}
    </div>
  );
}
