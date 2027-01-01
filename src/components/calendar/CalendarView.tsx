'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CalendarDays, CalendarX, ChevronLeft, ChevronRight, HeartPulse } from 'lucide-react';
import type { SignalRow } from '@/types/scanner';
import {
  daysUntil,
  eventRiskForTicker,
  eventTypeLabel,
  eventRiskClass,
  groupEventsByDate,
  namesItsCompany,
  stillOnItsMarketDay,
  type CalendarEvent,
  type MarketDays,
  type EventType,
} from '@/lib/calendar';
import { CalendarEventDrawer } from '@/components/calendar/CalendarEventDrawer';
import { RetryPrices } from '@/components/radar/RetryPrices';
import { Action, ListCard, Notice, PlainRow, SourceLine, TickerRow, kitChipClass, kitChipOnClass } from '@/components/ScreenKit';
import { ChartKeys, SeriesDot, lineRangeWords, oneScale, percentFromStart } from '@/components/ScreenKitCharts';
import { ChoiceList, OpeningRow, Sheet } from '@/components/ScreenKitForms';
import { onOrOff, useKeptChoice, type Fit } from '@/components/use-kept-choice';
import { LineRoom } from '@/components/radar/LinedList';
import { useRowCloses } from '@/components/radar/useRowCloses';
import { useScanLines } from '@/components/radar/useScanLines';
import { rowMove } from '@/components/radar/words';
import { dayLabel, DEFAULT_DAY_ZONE } from '@/lib/local-day';
import { figuresShown, priceText, type TickerPageMode } from '@/lib/ticker-screen';
import type { ScanLines } from '@/lib/watch-lines';
import { eventInZone } from './event-time';
import { KIND_SLOT, MONTH_WORD, SHEET_ORDER, TYPES, companyKindLine, kindsOf, marketRowLine, readWords, timeAndPlace, type CalendarNames } from './words';
import { DataMark } from '@/components/phone/DataLabel';

import { loadLocalHoldings, PORTFOLIO_CHANGED_EVENT } from '@/lib/local-portfolio';
import { loadLocalWatchlist, WATCHLIST_CHANGED_EVENT } from '@/lib/local-watchlist';

interface CalendarViewProps {
  zone?: string;
  holdingSymbols?: string[];
  watchSymbols?: string[];
  ownSymbols?: string[];
  solo?: boolean;
  signals: SignalRow[];
  mode?: TickerPageMode;
  /** The last 30 days of closes of each scanned name with a date, still being read when the page is drawn. */
  lines?: Promise<ScanLines>;
  /** Each scanned name's company and group, for the line under its ticker. */
  names?: CalendarNames;
  /** Server-fetched set: the synced tables when configured, re-anchored sample otherwise. */
  events: CalendarEvent[];
  source: 'live' | 'sample';
  /** Latest stored source read for an event on the board (ISO). */
  updatedAt?: string | null;
  /** Server-computed ISO day so SSR and hydration agree on what "today" is. */
  todayIso: string;
  /** Each market's own today, server-computed with todayIso: a date-only US row stays until New York's day ends. */
  marketToday?: MarketDays;
  /** The stored calendar failed or is empty, and only the dates held in code are listed: an empty list is then not "nothing". */
  partial?: boolean;
  /** The held ABS dates cover the 30 days. Without them an empty Economy list says no date is held, not that nothing is due. */
  economyCovered?: boolean;
}

/** The kit's chip. These are not the kit's `Chips`, which presses one at a time: My names holds beside a kind. */
const chip = (on: boolean) => `inline-flex min-h-11 items-center rounded-full px-4 text-sm max-md:min-h-11 ${on ? kitChipOnClass : kitChipClass}`;

const DAY = 86_400_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A kept type the list still offers, or none. */
const keptType: Fit<string> = (kept) => (kept === '' || (typeof kept === 'string' && Object.keys(TYPES).includes(kept)) ? kept : undefined);
/** A kept pick of the month or the week; null is no pick, so the window's width decides. */
const keptMonth: Fit<boolean | null> = (kept) => (kept === null || typeof kept === 'boolean' ? kept : undefined);
/** The room a price keeps while it is read, so no row grows when it arrives. */
const HELD_OPEN = '\u00a0';
/** How many names the scan does not price are asked for with every date on show: one read's worth. A chosen day asks for all of its own. */
const OTHERS_READ = 30;

/** What a company's row says of its price today. Empty for a name with none: the row then has its arrow alone. */
type RowFigures = { value?: string; sub?: string; subTone?: 'up' | 'down' | 'flat' };

/** A day's number in the week and the month: today's, or the chosen day's, in a round tint. */
const dayNumber = (on: boolean, faint = false) =>
  `mx-auto my-[2px] h-[28px] w-[28px] rounded-full text-center font-mono text-body leading-[28px] ${on ? 'bg-blue-tint font-semibold text-blue-info' : faint ? 'text-ink-3' : 'font-semibold text-ink'}`;

/** A day's button, aloud: the day, then each kind its dots stand for. */
const dayAloud = (day: string, events: readonly CalendarEvent[]) => [dayLabel(day), ...kindsOf(events).map((type) => MONTH_WORD[type])].join(', ');

/** One dot a kind, in the colours the keys name. The day's button says the kinds aloud. */
function DayDots({ events }: { events: readonly CalendarEvent[] }) {
  return <>{kindsOf(events).map((type) => <SeriesDot key={type} slot={KIND_SLOT[type]} />)}</>;
}

/** What each colour means, for the kinds on show. */
function KindKeys({ events }: { events: readonly CalendarEvent[] }) {
  const kinds = kindsOf(events);
  return kinds.length ? <ChartKeys label="What each dot means" keys={kinds.map((type) => ({ name: MONTH_WORD[type], slot: KIND_SLOT[type] }))} /> : null;
}

const CARD_LINK = 'inline-flex min-h-11 items-center text-sub text-blue-info underline-offset-2 hover:underline';

/** A swipe lands on the next Monday. Days without an event have no action. */
function WeekStrip({ today, events, selected, onSelect }: {
  today: string;
  events: CalendarEvent[];
  selected: string | null;
  onSelect: (day: string | null) => void;
}) {
  const start = Date.parse(today);
  const before = (new Date(start).getUTCDay() + 6) % 7;
  return (
    // One week in a card, as explore-calendar-v3.html draws it, swiped to the next: a dot a kind under each day, and what the colours mean.
    // On a very narrow screen the card gives up its sides, so seven 44px days still fit.
    <div data-week-card className="terminal-panel min-w-0 rounded-panel pb-[8px] max-[344px]:-mx-[12px] xl:hidden">
      <div data-day-grid aria-label="Weeks with upcoming events" role="group"
        className="no-scrollbar flex min-w-0 snap-x snap-mandatory overflow-x-auto overscroll-x-contain py-[8px]">
        {Array.from({ length: Math.ceil((30 + before) / 7) }, (_, week) => (
          <div key={week} className="grid w-full min-w-[308px] shrink-0 snap-start snap-always grid-cols-7 min-[360px]:px-[8px]">
            {Array.from({ length: 7 }, (_, index) => {
              const day = new Date(start + (week * 7 + index - before) * DAY).toISOString().slice(0, 10);
              const dayEvents = events.filter((event) => event.date === day);
              const hasEvents = dayEvents.length > 0;
              return (
                <button key={day} type="button" aria-pressed={day === selected} aria-current={day === today ? 'date' : undefined}
                  disabled={!hasEvents} aria-label={dayAloud(day, dayEvents)}
                  onClick={() => onSelect(selected === day ? null : day)}
                  className="min-h-[58px] min-w-11 rounded-control py-[4px] text-center text-xs text-ink-3 enabled:hover:bg-panel">
                  <span className="block">{'MTWTFSS'[index]}</span>
                  <span data-day-number className={`block ${dayNumber((selected ?? today) === day)}`}>{Number(day.slice(-2))}</span>
                  <span className="flex min-h-[12px] flex-wrap content-start justify-center gap-[2px]"><DayDots events={dayEvents} /></span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="px-[16px]">
        <KindKeys events={events} />
        {selected && <button type="button" onClick={() => onSelect(null)} className={CARD_LINK}>Show all dates</button>}
      </div>
    </div>
  );
}

export function CalendarView({ signals, mode = 'supabase', lines, names, events: allEvents, source, updatedAt, todayIso, marketToday, ownSymbols, solo, zone, holdingSymbols, watchSymbols, partial = false, economyCovered = true }: CalendarViewProps) {
  // Before the browser reports its width, CSS shows the week or the month. The list starts in its final column.
  const [wide, setWide] = useState<boolean | null>(null);
  // What the reader chose is kept with the page's place in history, so Back from a stock's page finds the calendar as
  // it was left. The month or the week is kept only when they picked it: with no pick the window's width decides.
  const [picked, setMonth] = useKeptChoice<boolean | null>('calendar.month', null, keptMonth);
  const month = picked ?? wide;
  const includeMonth = month !== false;
  const [typesOpen, setTypesOpen] = useState(false);
  const [filterType, setFilterType] = useKeptChoice<string>('calendar.type', '', keptType);
  const [showPortfolioOnly, setShowPortfolioOnly] = useKeptChoice('calendar.mine', false, onOrOff);
  // A kept day counts only while it is a day, and still inside the 30 days the list covers.
  const [selectedDay, setSelectedDay] = useKeptChoice<string | null>('calendar.day', null, (kept) =>
    kept === null || (typeof kept === 'string' && ISO_DAY.test(kept) && kept >= todayIso && kept <= new Date(Date.parse(todayIso) + 29 * DAY).toISOString().slice(0, 10)) ? kept : undefined);
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);
  const today = new Date(todayIso + 'T00:00:00Z');
  const [local, setLocal] = useState<{ held: string[]; watched: string[] }>({ held: [], watched: [] });
  useEffect(() => {
    const query = window.matchMedia?.('(min-width: 1280px)');
    const read = () => query?.matches ?? window.innerWidth >= 1280;
    setWide(read());
    // A window that crosses the width starts again from its own view, as it did before a pick was kept.
    const follow = () => { setWide(read()); setMonth(null); };
    query?.addEventListener?.('change', follow);
    return () => query?.removeEventListener?.('change', follow);
  }, [setMonth]);
  useEffect(() => {
    if (!solo) return;
    const sync = () => setLocal({
      held: loadLocalHoldings().map((item) => item.symbol),
      watched: loadLocalWatchlist().map((item) => item.symbol),
    });
    sync();
    window.addEventListener(PORTFOLIO_CHANGED_EVENT, sync);
    window.addEventListener(WATCHLIST_CHANGED_EVENT, sync);
    return () => {
      window.removeEventListener(PORTFOLIO_CHANGED_EVENT, sync);
      window.removeEventListener(WATCHLIST_CHANGED_EVENT, sync);
    };
  }, [solo]);
  const held = solo ? local.held : holdingSymbols ?? [];
  const watched = solo ? local.watched : watchSymbols ?? [];
  const mine = new Set((solo ? [...held, ...watched] : ownSymbols ?? []).map((s) => s.toUpperCase()));
  const { events, times } = useMemo(() => {
    const placed = allEvents.map((event) => eventInZone(event, zone ?? DEFAULT_DAY_ZONE));
    return { events: placed.map((item) => item.event), times: new Map(placed.map(({ event, time }) => [event.id, time])) };
  }, [allEvents, zone]);
  // The next 30 days from the reader's today, plus a date-only row whose own market's day has not ended yet.
  const inWindow = (event: CalendarEvent) => {
    const days = daysUntil(event.date, today);
    return (days >= 0 || Boolean(marketToday && stillOnItsMarketDay(event, marketToday))) && days < 30;
  };
  // The scan's names, with the signals' own company as the fallback.
  const companies = useMemo<CalendarNames>(() => ({
    ...Object.fromEntries(signals.map((signal) => [signal.symbol, { company: signal.companyName }])),
    ...names,
  }), [signals, names]);
  // A row Lyra cannot name ("AIMUF Earnings", no company, no time) is left out everywhere: list, day strip and month.
  // A ticker the scan carries, or one of the reader's own, is always named.
  const known = new Set([...Object.keys(companies).map((symbol) => symbol.toUpperCase()), ...mine]);
  const listed = events.filter((event) => namesItsCompany(event, known));
  const filtered = listed.filter((event) => {
    if (filterType && event.type !== filterType) return false;
    if (showPortfolioOnly && event.ticker && !mine.has(event.ticker.toUpperCase())) return false;
    return inWindow(event);
  });
  const shown = selectedDay ? filtered.filter((event) => event.date === selectedDay) : filtered;
  // "Nothing in the next 30 days" is only true of the whole window. A type, a day or My names with nothing says so about itself.
  const windowHasEvents = listed.some(inWindow);
  const typeWord = filterType ? (TYPES[filterType as EventType] ?? 'events').toLowerCase() : 'events';
  // My names with nothing, while other names have dates of the same kind: empty for the reader's names, not for the market.
  const othersHave = showPortfolioOnly && listed.some((event) => (!filterType || event.type === filterType) && inWindow(event));
  // My names alone with nothing, as the render draws "Nothing coming": its words, and Show all events.
  const mineAlone = othersHave && !filterType;
  // Economy alone with nothing is "nothing due" only when Lyra holds every date it would list.
  const economyAlone = filterType === 'macro' && !othersHave;
  const emptyLine = selectedDay
    ? 'Nothing on this date'
    : partial
      ? `No ${typeWord} to show`
    : economyAlone
      ? economyCovered ? 'Nothing due in the next 30 days' : 'No economy dates held for all of the next 30 days'
    : mineAlone
      ? 'Nothing in the next 30 days'
      : othersHave
        ? `No ${typeWord} for your names in the next 30 days`
        : filterType && windowHasEvents && !showPortfolioOnly
          ? `No ${typeWord} in the next 30 days`
          : 'Nothing in the next 30 days';
  const emptySecond = selectedDay || partial ? undefined
    : economyAlone && !economyCovered ? 'The ABS dates Lyra holds stop before then.'
    : mineAlone ? 'None of your names has a dated event.'
      : othersHave ? `Other names have ${typeWord} in this window.`
        : showPortfolioOnly ? 'No matching events for your names or the wider market.'
          : filterType && windowHasEvents ? 'Other event types have events in this window.' : undefined;
  // Warnings use only visible, confirmed events. A made-up date cannot raise a warning.
  const risks = (source === 'sample' ? [] : signals).flatMap((signal) => {
    if (signal.sample) return [];
    const risk = eventRiskForTicker(signal.symbol, signals, shown, today);
    if (risk === 'low') return [];
    const next = shown.find((event) => event.ticker === signal.symbol && event.importance === (risk === 'elevated' ? 'high' : 'medium'));
    return next ? [{ symbol: signal.symbol, risk, days: daysUntil(next.date, today) }] : [];
  }).sort((a, b) => a.risk.localeCompare(b.risk) || a.days - b.days);
  // Each company row's price: the scan's where it holds the name, else the last close. A listing has none before its first day.
  const live = source === 'live';
  const bySymbol = useMemo(() => new Map(signals.map((signal) => [signal.symbol, signal])), [signals]);
  const tickers = [...new Set(shown.flatMap((event) => (event.ticker && event.type !== 'ipo' ? [event.ticker] : [])))];
  const scanned = (symbol: string) => {
    const signal = bySymbol.get(symbol);
    return signal && Number.isFinite(signal.close) && figuresShown(signal, mode) && !(live && signal.sample) ? signal : undefined;
  };
  const unscanned = live ? tickers.filter((symbol) => !scanned(symbol)) : [];
  const asked = selectedDay ? unscanned : unscanned.slice(0, OTHERS_READ);
  const others = useRowCloses(asked);
  const someNotAsked = unscanned.some((symbol) => !asked.includes(symbol) && !others.rows[symbol]);
  const scanLines = useScanLines(live ? lines : undefined);
  const drawn = new Map(live ? tickers.flatMap((symbol) => {
    const closes = scanLines[symbol]?.closes ?? others.rows[symbol]?.line;
    return closes ? [[symbol, percentFromStart(closes)] as const] : [];
  }) : []);
  // Percent changes on one scale for the rows on show, as on Today's scan.
  const range = oneScale([...drawn.values()]);
  const figuresOf = (event: CalendarEvent): RowFigures => {
    if (!event.ticker || event.type === 'ipo') return {};
    const signal = scanned(event.ticker);
    if (signal) {
      const move = rowMove(signal, mode);
      return { value: priceText(signal, mode), sub: move?.text, subTone: move?.tone ?? 'flat' };
    }
    const close = others.rows[event.ticker]?.price;
    if (close) return { value: close.value, sub: close.sub, subTone: close.tone };
    if (!asked.includes(event.ticker) || others.status === 'failed') return {};
    return others.status === 'reading' ? { value: HELD_OPEN, sub: HELD_OPEN, subTone: 'flat' } : { value: '', sub: 'Price not read', subTone: 'flat' };
  };
  const lineOf = (event: CalendarEvent, figures: RowFigures): ReactNode => (live && event.ticker && figures.value !== undefined ? <LineRoom values={drawn.get(event.ticker)} range={range} /> : undefined);
  const priced = live && tickers.some((symbol) => scanned(symbol) || others.rows[symbol]);
  const pricesFailed = asked.length > 0 && others.status === 'failed' && !asked.some((symbol) => others.rows[symbol]);
  function choose(type: string) {
    setFilterType(type);
    setSelectedDay(null);
  }
  function clear() {
    choose('');
    setShowPortfolioOnly(false);
  }
  const active = selectedEvent?.ticker?.toUpperCase();
  const advanced = filterType && !['earnings', 'macro', 'ipo'].includes(filterType);

  return (
    <div className="grid min-w-0 grid-cols-1 gap-[12px]">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Calendar filters">
        <button type="button" className={chip(!showPortfolioOnly && !filterType)} aria-pressed={!showPortfolioOnly && !filterType} onClick={clear}>All</button>
        <button type="button" className={chip(showPortfolioOnly)} aria-pressed={showPortfolioOnly}
          onClick={() => { setSelectedDay(null); setShowPortfolioOnly(!showPortfolioOnly); }}>My names</button>
        {(['earnings', 'macro', 'ipo'] as const).map((type) => (
          <button key={type} type="button" className={chip(filterType === type)} aria-pressed={filterType === type}
            onClick={() => choose(filterType === type ? '' : type)}>{TYPES[type]}</button>
        ))}
        <button type="button" className={chip(!!advanced)} aria-haspopup="dialog" aria-pressed={!!advanced} onClick={() => setTypesOpen(true)}>
          {advanced ? TYPES[filterType as EventType] : 'More'}
        </button>
      </div>
      <Sheet open={typesOpen} title="Show" onClose={() => setTypesOpen(false)}>
        <ChoiceList
          label="Event type"
          mark="check"
          value={filterType || 'all'}
          onChange={(next) => choose(next === 'all' ? '' : next)}
          choices={[{ value: 'all', label: 'All event types' }, ...SHEET_ORDER.map((type) => ({ value: type as string, label: TYPES[type] }))]}
        />
        <div className="mt-[12px] space-y-[8px]">
          {/* Not in the render: the month grid on a phone, one tap deeper. From 1280 it is always beside the list. */}
          <div className="xl:hidden">
            <Action quiet wide onClick={() => { setMonth(!month); setSelectedDay(null); setTypesOpen(false); }}>{month ? 'Week view' : 'Month view'}</Action>
          </div>
          <Action wide onClick={() => setTypesOpen(false)}>Done</Action>
        </div>
      </Sheet>
      {!month && <WeekStrip today={todayIso} events={filtered} selected={selectedDay} onSelect={setSelectedDay} />}
      {/* The demo tour's dates are made up: said once above them, and again on every row. */}
      {source === 'sample' && <p className="flex"><DataMark kind="sample" /></p>}
      <div className={`grid min-w-0 items-start gap-[12px] ${includeMonth ? 'xl:grid-cols-[minmax(560px,1.25fr)_minmax(0,1fr)]' : ''}`}>
        {includeMonth && <MonthCalendar desktopOnly={month === null} events={filtered} source={source} todayIso={todayIso} selected={selectedDay} onSelectDay={setSelectedDay} onSelectEvent={setSelectedEvent} onWeek={() => setMonth(false)} />}
        <div className={`min-w-0 space-y-[12px] ${includeMonth ? 'xl:col-start-2' : ''}`}>
          {!shown.length && (
            <>
              <Notice icon={CalendarX} headline={emptyLine} lines={emptySecond ? [emptySecond] : undefined} />
              {/* With a kind chosen too, Show all names keeps the kind. */}
              {!selectedDay && othersHave && !mineAlone
                ? <Action quiet wide onClick={() => setShowPortfolioOnly(false)}>Show all names</Action>
                : (showPortfolioOnly || filterType || selectedDay) && <Action quiet wide onClick={clear}>Show all events</Action>}
            </>
          )}
          {groupEventsByDate(shown).map(({ date, events: dayEvents }) => (
            // The day's name inside its card, as explore-calendar-v3.html draws it.
            <ListCard key={date} title={dayLabel(date)}>
              {dayEvents.map((event) => {
                const open = () => setSelectedEvent(event);
                const sample = source === 'sample';
                if (event.ticker) {
                  const figures = figuresOf(event);
                  return (
                    <TickerRow key={event.id} symbol={event.ticker} company={companyKindLine(event, companies)} slot={KIND_SLOT[event.type]} {...figures} spark={lineOf(event, figures)}
                      onOpen={open} note={sample ? <DataMark kind="sample" /> : undefined} />
                  );
                }
                const { clock, place } = timeAndPlace(times.get(event.id));
                return (
                  <PlainRow key={event.id} name={event.title} second={`${sample ? 'Sample · ' : ''}${marketRowLine(event)}`} slot={KIND_SLOT[event.type]}
                    value={clock ?? (event.type === 'options_expiry' ? 'All day' : undefined)} valueNote={place}
                    icon={event.type === 'macro' ? HeartPulse : CalendarDays} group={event.type === 'macro' ? 'research' : 'discover'} onClick={open} />
                );
              })}
            </ListCard>
          ))}
          {/* Said once for every card. The words keep a row of their own while there is no line, so nothing moves when the lines arrive. */}
          {pricesFailed ? (
            <div>
              <p data-price-source className="text-small text-ink-3">The prices could not be read just now.</p>
              <RetryPrices again={others.again} />
            </div>
          ) : live && tickers.length > 0 ? (
            <p data-lines-span aria-hidden={drawn.size ? undefined : true} className="text-small text-ink-3 max-[359px]:hidden">
              {drawn.size ? `Lines show 30 days${range ? `, ${lineRangeWords(range)}` : ''}` : HELD_OPEN}
            </p>
          ) : null}
          {someNotAsked && !pricesFailed ? <p className="text-small text-ink-3">Choose a day to see the rest of its prices.</p> : null}
        </div>
      </div>
      {/* Not in the render: which scored names have a date close by, one tap deeper. */}
      {risks.length > 0 && (
        <ListCard label="More about these dates">
          <OpeningRow name="Event Risk Alert" second={risks.length === 1 ? '1 active setup has an event within 7 days' : `${risks.length} active setups have an event within 7 days`}>
            <p className="text-xs text-ink-2">Active setups with upcoming high or medium importance events within 7 days</p>
            <div className="mt-2 flex flex-wrap gap-1">
              {risks.map(({ symbol, risk, days }) => (
                <div key={symbol} className={`rounded-cell border px-2 py-1 font-mono text-xs ${eventRiskClass(risk)}`}>
                  <span className="font-semibold">{symbol}</span><span className="ml-2">in {days}d</span>
                </div>
              ))}
            </div>
          </OpeningRow>
        </ListCard>
      )}
      <SourceLine words={source === 'sample' ? 'Sample set - not live events' : [readWords(shown, updatedAt, zone ?? DEFAULT_DAY_ZONE), priced ? 'Prices: Yahoo Finance' : ''].filter(Boolean).join(' · ')} />
      <CalendarEventDrawer event={selectedEvent} names={companies} signals={signals} events={events} source={source} todayIso={todayIso} marketToday={marketToday}
        price={selectedEvent ? { ...figuresOf(selectedEvent), line: selectedEvent.ticker ? drawn.get(selectedEvent.ticker) : undefined } : undefined}
        time={selectedEvent && times.get(selectedEvent.id)} held={!!active && held.includes(active)} watched={!!active && watched.includes(active)}
        onClose={() => setSelectedEvent(null)} />
    </div>
  );
}

const WEEK_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

/**
 * A month of the week strip's parts, as explore-calendar-v3.html draws it: the day's number, today or the chosen day in
 * the round tint, a dot a kind, and what the colours mean. The days either side of the month are there, in quieter ink.
 * On a phone a day is one button that shows that day's dates under the month. Wider, each date is named under its day.
 */
function MonthCalendar({
  desktopOnly,
  events,
  source,
  todayIso,
  selected,
  onSelectDay,
  onSelectEvent,
  onWeek,
}: {
  desktopOnly: boolean;
  events: CalendarEvent[];
  source: 'live' | 'sample';
  todayIso: string;
  selected: string | null;
  onSelectDay: (day: string | null) => void;
  onSelectEvent: (event: CalendarEvent) => void;
  onWeek: () => void;
}) {
  const MIN_OFFSET = 0;
  const last = new Date(Date.parse(todayIso) + 29 * DAY);
  const MAX_OFFSET = (last.getUTCFullYear() - Number(todayIso.slice(0, 4))) * 12 + last.getUTCMonth() + 1 - Number(todayIso.slice(5, 7));
  const [monthOffset, setMonthOffset] = useState(0);
  // A day shows two events; "+N more" opens the rest of that day in its cell.
  const [openDay, setOpenDay] = useState<string | null>(null);

  // Every day here is an ISO day counted in UTC, so no cell depends on the browser's own zone.
  const first = Date.UTC(Number(todayIso.slice(0, 4)), Number(todayIso.slice(5, 7)) - 1 + monthOffset, 1);
  const shownMonth = new Date(first).toISOString().slice(0, 7);
  const monthLabel = new Date(first).toLocaleDateString('en-AU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  // The week starts on Monday, as the week strip's does.
  const before = (new Date(first).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(new Date(first).getUTCFullYear(), new Date(first).getUTCMonth() + 1, 0)).getUTCDate();
  const weeks = Array.from({ length: Math.ceil((before + daysInMonth) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, index) => new Date(first + (week * 7 + index - before) * DAY).toISOString().slice(0, 10)));

  const eventsByDate = new Map<string, CalendarEvent[]>();
  for (const event of events) eventsByDate.set(event.date, [...(eventsByDate.get(event.date) ?? []), event]);

  return (
    <section aria-label={`${monthLabel}, by day`} className={`terminal-panel min-w-0 overflow-hidden rounded-panel ${desktopOnly ? 'hidden xl:block' : ''}`}>
      <div data-name-row className="flex items-center justify-between gap-2 px-[14px] pt-[8px]">
        <h2 className="flex min-w-0 items-center gap-2 text-body font-semibold text-ink">
          {monthLabel}
          {source === 'sample' && (
            <DataMark kind="sample" />
          )}
        </h2>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMonthOffset((o) => Math.max(MIN_OFFSET, o - 1))}
            disabled={monthOffset <= MIN_OFFSET}
            aria-label="Previous month"
            className="grid h-11 w-11 place-items-center rounded-control text-ink-2 transition hover:bg-panel hover:text-ink disabled:opacity-30 md:h-7 md:w-7 md:min-h-11 md:min-w-11"
          >
            <ChevronLeft aria-hidden size={18} />
          </button>
          <button
            type="button"
            onClick={() => setMonthOffset((o) => Math.min(MAX_OFFSET, o + 1))}
            disabled={monthOffset >= MAX_OFFSET}
            aria-label="Next month"
            className="grid h-11 w-11 place-items-center rounded-control text-ink-2 transition hover:bg-panel hover:text-ink disabled:opacity-30 md:h-7 md:w-7 md:min-h-11 md:min-w-11"
          >
            <ChevronRight aria-hidden size={18} />
          </button>
        </div>
      </div>

      <div className="overflow-x-auto px-[8px]">
        <table data-day-grid className="w-full table-fixed text-xs [--table-min:0px] md:min-w-[560px] xl:min-w-0">
          <thead className="text-ink-3">
            <tr>
              {WEEK_DAYS.map((day) => (
                // The whole day's name is the label. Not a hidden span: one in a column scrolled out of the card makes a phone's page slide.
                <th key={day} scope="col" abbr={day} aria-label={day} className="py-[5px] font-normal">{day[0]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week[0]}>
                {week.map((day) => {
                  const dayEvents = eventsByDate.get(day) ?? [];
                  return (
                    <td key={day} aria-current={day === todayIso ? 'date' : undefined} className="p-[1px] align-top">
                      <div className="relative min-h-[52px] pb-[4px]">
                        <div data-day-number className={dayNumber((selected ?? todayIso) === day, !day.startsWith(shownMonth))}>{Number(day.slice(-2))}</div>
                        {dayEvents.length > 0 && (
                          <>
                            <span className="flex min-h-[12px] flex-wrap content-start justify-center gap-[2px] md:hidden"><DayDots events={dayEvents} /></span>
                            {/* The whole day on a phone. Wider, its number, since each date under it opens on its own. */}
                            <button
                              type="button"
                              aria-label={dayAloud(day, dayEvents)}
                              aria-pressed={selected === day}
                              onClick={() => onSelectDay(selected === day ? null : day)}
                              className="absolute inset-x-0 top-0 h-[32px] rounded-control max-md:h-full max-md:min-h-11"
                            />
                            <div className="mt-1 space-y-[2px] max-md:hidden">
                              {(openDay === day ? dayEvents : dayEvents.slice(0, 2)).map((event) => (
                                <button
                                  type="button"
                                  key={event.id}
                                  onClick={() => onSelectEvent(event)}
                                  className="flex min-h-7 w-full min-w-0 items-center gap-1 rounded-control px-1 py-0.5 text-left text-xs font-semibold text-ink transition hover:bg-panel max-md:min-h-11 max-md:px-2 max-md:text-xs pointer-coarse:min-h-11"
                                  title={`${event.title} - ${eventTypeLabel(event.type)}`}
                                >
                                  <SeriesDot slot={KIND_SLOT[event.type]} />
                                  <span className="truncate">{event.ticker ?? MONTH_WORD[event.type]}</span>
                                </button>
                              ))}
                              {dayEvents.length > 2 && (
                                <button
                                  type="button"
                                  aria-expanded={openDay === day}
                                  onClick={() => setOpenDay(openDay === day ? null : day)}
                                  className="flex min-h-7 w-full items-center rounded-control px-1 text-left text-xs text-ink-3 transition hover:text-ink max-md:min-h-11 max-md:px-2 max-md:text-xs pointer-coarse:min-h-11"
                                >
                                  {openDay === day ? 'Show fewer' : `+${dayEvents.length - 2} more`}
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-x-[16px] px-[16px] pb-[8px] pt-[4px]">
        <KindKeys events={weeks.flat().flatMap((day) => eventsByDate.get(day) ?? [])} />
        {selected && <button type="button" onClick={() => onSelectDay(null)} className={CARD_LINK}>Show all dates</button>}
        <button type="button" onClick={onWeek} className={`${CARD_LINK} xl:hidden`}>Back to the week view</button>
      </div>
    </section>
  );
}
