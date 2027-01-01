'use client';

import { useEffect, useMemo, useState } from 'react';
import { Newspaper } from 'lucide-react';
import { useBookSymbols } from '@/components/briefing/useDeviceSymbols';
import { DetailDrawer } from '@/components/DetailDrawer';
import { DataMark } from '@/components/phone/DataLabel';
import { Beside, OPENED_COLUMN, useBeside, useCursorBeside } from '@/components/radar/Beside';
import { LineRoom, LinedList } from '@/components/radar/LinedList';
import { ClosesPrice } from '@/components/radar/OpenedPrice';
import { RetryPrices } from '@/components/radar/RetryPrices';
import { useRowCloses } from '@/components/radar/useRowCloses';
import { Action, HeadlineFigure, HeadlineRow, ListCard, Notice, PlainRow, TickerRow } from '@/components/ScreenKit';
import { ChartKeys, DatesLine, oneScale, percentFromStart } from '@/components/ScreenKitCharts';
import { Chips, PageHeader } from '@/components/ScreenKitForms';
import { atLeast, oneOf, useKeptChoice } from '@/components/use-kept-choice';
import { safeSourceUrl } from '@/components/SourceLink';
import { ScoreLabel } from '@/components/track-record/ScoreLabel';
import { localDayIso, withWeekday } from '@/lib/local-day';
import { scoredAtWords } from '@/lib/score-words';
import { SMART_MONEY, eventDay, isExampleRow, type Backer, type SmartMoneyItem } from '@/lib/smart-money';
import { clockIn } from '@/lib/timezone';
import type { BriefingBook } from '@/lib/updates/book';

const BACKER_KIND: Record<Backer, string> = { government: 'Government', 'big-tech': 'Big tech', 'big-ai': 'Big AI' };
/** One colour a kind of backer, on the line and on its rows. Never the kit's green, beside a price whose green means up. */
const BACKER_SLOT: Record<Backer, number> = { government: 0, 'big-tech': 1, 'big-ai': 4 };

const SYDNEY = 'Australia/Sydney';

/** The visible mark on every example row: no invented catalyst sits unmarked beside a real company name. */
function ExampleChip() {
  return (
    <span data-example-mark className="inline-flex items-center gap-1 text-xs text-ink-2">
      <DataMark kind="example" /> made-up catalyst
    </span>
  );
}

/** The room a price keeps while it is read, so no row grows when it arrives. */
const HELD_OPEN = '\u00a0';

/** Events shown before "Show older". */
const PAGE = 10;
const keptChoice = oneOf<string>(['all', 'mine', ...Object.keys(BACKER_KIND)]);

/**
 * What names each event in the address: its ticker, the moment it surfaced and who backed it. One headline can name two
 * backers of a kind for one company, so from the second on they are numbered, and a tap opens the row it was on.
 */
function eventKeys(items: SmartMoneyItem[]): Map<SmartMoneyItem, string> {
  const times = new Map<string, number>();
  return new Map(items.map((item) => {
    const key = `${item.ticker}-${Math.floor(Date.parse(item.date) / 1000)}-${item.backer}`;
    const nth = (times.get(key) ?? 0) + 1;
    times.set(key, nth);
    return [item, nth > 1 ? `${key}-${nth}` : key] as const;
  }));
}

const HOUR_MS = 3_600_000;
/**
 * The first trading day to close after a headline, where the price line is marked. Markets here close at 4pm, eight
 * hours before midnight, so a headline after the close belongs to the next day. The words beside the mark stay in Sydney's day.
 */
const closedAfter = (item: SmartMoneyItem) =>
  localDayIso(new Date(Date.parse(item.date) + 8 * HOUR_MS), item.ticker.endsWith('.AX') ? SYDNEY : 'America/New_York');

/** The event open is kept in the address, so a reload keeps it. Nothing is added to the history: the list never left the screen. */
function keepInAddress(event: string | null) {
  const query = new URLSearchParams(window.location.search);
  if (event) query.set('event', event);
  else query.delete('event');
  const words = query.toString();
  window.history.replaceState(null, '', `/smart-money${words ? `?${words}` : ''}`);
}

/**
 * When each event surfaced, on a line as long as what was read (explore-smart-money-v3.html). The drawing has thirty
 * days; Lyra reads the latest headlines and keeps none, so the line says the days it did read and no more.
 */
function EventLine({ items, from, to }: { items: SmartMoneyItem[]; from: string; to: string }) {
  const [start, end] = [Date.parse(from), Date.parse(to)];
  if (!(end > start)) return null;
  const at = (iso: string) => Math.min(1, Math.max(0, (Date.parse(iso) - start) / (end - start)));
  const middle = new Date((start + end) / 2).toISOString();
  const oneDay = eventDay(from) === eventDay(to);
  const words = (iso: string) => (oneDay ? clockIn(new Date(iso), SYDNEY) : eventDay(iso));
  const ticks = [
    { text: words(from), at: 0 },
    ...(oneDay || eventDay(middle) === eventDay(from) || eventDay(middle) === eventDay(to) ? [] : [{ text: words(middle), at: 0.5 }]),
    { text: words(to), at: 1 },
  ];
  const span = oneDay ? `${words(from)} to ${words(to)} on ${eventDay(to)}` : `${words(from)} to ${words(to)}`;
  return (
    <DatesLine
      none
      label={items.length ? `Headlines from ${span}: ${items.map((item) => `${item.ticker} ${eventDay(item.date)}`).join(', ')}` : `Headlines from ${span}, with no backing event`}
      dots={items.map((item) => ({ name: item.ticker, at: at(item.date), slot: BACKER_SLOT[item.backer] }))}
      ticks={ticks}
    />
  );
}

/** Exact repeats (same ticker, backer and catalyst) count once, and the newest event by its feed date comes first. */
function tidy(items: SmartMoneyItem[]): SmartMoneyItem[] {
  const seen = new Set<string>();
  const once = items.filter((item) => {
    const key = `${item.ticker}|${item.backerName}|${item.catalyst}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return once.sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || 0);
}

/** Only the unchecked rows are drawn as examples; a checked row is not one. */
const EXAMPLE_ROWS = SMART_MONEY.filter(isExampleRow);

/** An event opened: the price with the day it surfaced marked, the event itself, then the headline it came from. */
function EventOpened({ item, live, priced, score, scoredDay }: { item: SmartMoneyItem; live: boolean; priced: boolean; score?: number; scoredDay?: string }) {
  // Only a real web address is linked, and only for an event read from the feed.
  const link = live ? safeSourceUrl(item.url) : null;
  return (
    <>
      {live ? null : <p className="flex"><ExampleChip /></p>}
      {priced ? <ClosesPrice symbol={item.ticker} day={{ date: closedAfter(item), title: eventDay(item.date), detail: 'Surfaced' }} /> : null}
      <ListCard title={item.catalyst}>
        <PlainRow tall name="Backer" second={item.backerName} value={BACKER_KIND[item.backer]} />
        <PlainRow tall name="Surfaced" value={live ? eventDay(item.date) : 'Example, no real date'} />
        {score !== undefined ? <PlainRow tall name="Score at last scan" value={String(Math.round(score))} second={scoredAtWords(scoredDay)} /> : null}
        {!live ? <PlainRow tall name="Source" value="Example" /> : null}
      </ListCard>
      {score !== undefined ? <ScoreLabel /> : null}
      {live ? (
        <ListCard title="Source headline" foot={['The event above is an AI summary of this headline.', 'It is news, not a price signal.']}>
          <HeadlineRow icon={Newspaper} group="research" title={item.headline ?? item.source} meta={`${item.source} · ${eventDay(item.date)}`} href={link ?? undefined} external />
        </ListCard>
      ) : null}
      {link ? <Action wide external href={link}>Open the headline</Action> : null}
      <Action quiet={Boolean(link)} wide href={`/tickers/${item.ticker}`}>Open {item.ticker}</Action>
      <p className="text-xs leading-4 text-ink-3">
        {live ? '' : 'Example row: the catalyst is made up and is not a real backing event. '}Research only, not financial advice.
      </p>
    </>
  );
}

/**
 * Smart Money - small caps catching government / big-tech / big-AI money. News-driven, so
 * it sits outside the deterministic engine. Tap a row for what happened and its headline: over the list on a phone,
 * beside it on a laptop.
 */
export function SmartMoneyCard({ items: given = EXAMPLE_ROWS, live = false, book, groups: industries = {}, scores = {}, scoredDays = {}, priced = [], readClock, readFrom, readAt }: {
  items?: SmartMoneyItem[];
  live?: boolean;
  book?: BriefingBook;
  /** The industry group of each name the scan list knows: "Semiconductors". */
  groups?: Record<string, string>;
  /** The score at the last scan, for the names Lyra scores. */
  scores?: Record<string, number>;
  /** The day each of those scores counts to (YYYY-MM-DD), where the scan kept one. */
  scoredDays?: Record<string, string>;
  /** Tickers whose company is the one their event names, so their price is that company's. */
  priced?: readonly string[];
  /** When the headlines were read, in Sydney: "5:34pm". */
  readClock?: string;
  /** The times of the oldest headline read and of the read itself. */
  readFrom?: string;
  readAt?: string;
}) {
  const items = useMemo(() => tidy(given), [given]);
  const keys = useMemo(() => eventKeys(items), [items]);
  const eventKey = (item: SmartMoneyItem) => keys.get(item) ?? '';
  const about = (item: SmartMoneyItem) => [item.company, industries[item.ticker]].filter(Boolean).join(' · ');
  const [opened, setOpened] = useState<string | null>(null);
  useEffect(() => setOpened(new URLSearchParams(window.location.search).get('event')), []);
  const open = (item: SmartMoneyItem | null) => {
    setOpened(item ? eventKey(item) : null);
    keepInAddress(item ? eventKey(item) : null);
  };
  const selected = items.find((item) => eventKey(item) === opened) ?? null;
  const beside = useBeside();

  const names = useBookSymbols(book);
  // Kept with the page's place in history, so Back from a company's page finds the list as it was left. The event
  // open is in the address already: writing it there clears the entry, and the choices are put back on the next draw.
  const [choice, setChoice] = useKeptChoice<string>('smart.choice', 'all', keptChoice);
  const [limit, setLimit] = useKeptChoice('smart.limit', PAGE, atLeast(PAGE));
  const groups = (Object.keys(BACKER_KIND) as Backer[]).map((value) => ({
    value, label: BACKER_KIND[value],
    count: items.filter((item) => item.backer === value).length,
  })).filter((group) => group.count);
  const filters = [
    { value: 'all', label: 'All' },
    ...groups,
    ...(live && names.length ? [{ value: 'mine', label: 'Your names' }] : []),
  ];
  const active = filters.some((item) => item.value === choice) ? choice : 'all';
  const visible = items.filter((item) => active === 'all' || (active === 'mine' ? names.includes(item.ticker) : item.backer === active));
  const shown = visible.slice(0, limit);
  const { list, column } = useCursorBeside(beside, selected ? eventKey(selected) : undefined, shown.map(eventKey));
  const hasPrice = (item: SmartMoneyItem) => live && priced.includes(item.ticker);
  const closes = useRowCloses(shown.filter(hasPrice).map((item) => item.ticker));
  const drawn = new Map(shown.filter(hasPrice).flatMap(({ ticker }) => (closes.rows[ticker] ? [[ticker, percentFromStart(closes.rows[ticker].line)] as const] : [])));
  const range = oneScale([...drawn.values()]);
  const lines = shown.some(hasPrice) && (closes.status !== 'failed' || drawn.size > 0);
  // Both lines of a price keep their room while it is read, then say it was not. A name whose company is not confirmed has none to
  // wait for, and where the whole read failed the page says so once.
  const priceOf = (item: SmartMoneyItem) => {
    if (!hasPrice(item)) return {};
    const row = closes.rows[item.ticker];
    if (row) return { value: row.price.value, sub: row.price.sub, subTone: row.price.tone };
    if (closes.status === 'failed') return {};
    const reading = closes.status === 'reading';
    return { value: reading ? HELD_OPEN : '', sub: reading ? HELD_OPEN : 'Price not read', subTone: 'flat' as const };
  };
  const newest = shown.map(({ ticker }) => (drawn.has(ticker) ? closes.rows[ticker]!.to : '')).sort().at(-1);
  const from = readFrom ?? items.at(-1)?.date;
  const openedView = selected ? (
    <EventOpened key={eventKey(selected)} item={selected} live={live} priced={hasPrice(selected)} score={scores[selected.ticker]} scoredDay={scoredDays[selected.ticker]} />
  ) : null;

  return (
    <Beside
      opened={
        beside && selected ? (
          <section ref={column} tabIndex={-1} aria-label={`${selected.ticker} opened`} className={`${OPENED_COLUMN} space-y-3`}>
            <PageHeader title={selected.ticker} sub={about(selected)} onBack={() => open(null)} />
            {openedView}
          </section>
        ) : null
      }
    >
      <div className="terminal-panel space-y-[12px] rounded-panel p-[16px]">
        <HeadlineFigure label="Backing events" value={String(items.length)}
          tags={live ? <span className="text-xs text-ink-3">From the latest headlines</span> : <DataMark kind="sample" />} />
        {live && from && readAt ? <EventLine items={items} from={from} to={readAt} /> : null}
        <ChartKeys label="Backing events by who backs them" keys={groups.map((group) => ({ name: group.label, slot: BACKER_SLOT[group.value], value: String(group.count) }))} />
      </div>
      {filters.length > 2 && <Chips label="Backing" value={active} onChange={setChoice} options={filters} />}
      {!!items.length && !visible.length && <p role="status" className="py-3 text-sub text-ink-2">No backing events for your names in this read.</p>}
      {items.length === 0 && <Notice headline="Nothing found" lines={[`Lyra read the latest headlines${readClock ? ` at ${readClock} Sydney time` : ''} and found no small-cap backing events.`]} />}
      {visible.length > 0 && (
        <div ref={list}>
          <LinedList title="Newest first" label="Backing events" lines={lines} drawn={drawn.size > 0} range={range}>
            {shown.map((item) => (
              <TickerRow
                key={`${item.ticker}-${item.backerName}-${item.date}-${item.catalyst}`}
                symbol={item.ticker}
                company={item.backerName}
                {...priceOf(item)}
                spark={lines ? <LineRoom values={drawn.get(item.ticker)} range={range} /> : undefined}
                // What happened in its backer's colour, then the feed's day: a made-up event has no day to show.
                reasons={[{ short: item.catalyst, long: item.catalyst, slot: BACKER_SLOT[item.backer] }, ...(live ? [eventDay(item.date)] : [])]}
                note={live ? undefined : <ExampleChip />}
                picked={beside && selected === item}
                onOpen={() => open(item)}
              />
            ))}
          </LinedList>
        </div>
      )}
      {newest || (shown.some(hasPrice) && closes.status === 'failed') ? (
        <p data-price-source className="text-small text-ink-3">{newest ? `Daily closes: Yahoo Finance, to ${withWeekday(newest)}` : 'The prices could not be read just now.'}</p>
      ) : null}
      {newest && closes.status === 'failed' ? <p role="status" className="text-small text-ink-3">Some prices could not be read just now.</p> : null}
      <RetryPrices again={closes.again} />
      {visible.length > limit && (
        <Action quiet wide onClick={() => setLimit((n) => n + PAGE)}>
          Show older
        </Action>
      )}
      {visible.length > 0 && (
        <p className="text-xs text-ink-3">
          {live
            ? 'Open a row to check the Finnhub source behind each AI summary.'
            : 'These rows are examples, not live news: the company names are real but the catalysts and dates are made up to show the layout.'}
        </p>
      )}

      <DetailDrawer back open={!!selected && !beside} onClose={() => open(null)} title={selected?.ticker ?? ''} subtitle={selected ? about(selected) : ''}>
        {beside ? null : openedView}
      </DetailDrawer>
    </Beside>
  );
}
