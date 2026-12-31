'use client';

import { ArrowUpRight } from 'lucide-react';
import { DetailDrawer } from '@/components/DetailDrawer';
import { SourceLink } from '@/components/SourceLink';
import { Action, HeadlineFigure, KeyValueLine, ListCard, PlainRow, SourceLine, TickerRow } from '@/components/ScreenKit';
import { DatesLine, oneScale } from '@/components/ScreenKitCharts';
import { OpeningRow } from '@/components/ScreenKitForms';
import { DataMark } from '@/components/phone/DataLabel';
import { LineRoom } from '@/components/radar/LinedList';
import { dayLabel, localDayIso, noYear } from '@/lib/local-day';
import { daysUntil, eventRiskForTicker, macroEventMeta, stillOnItsMarketDay, todayInMarketWords, type CalendarEvent, type MarketDays } from '@/lib/calendar';
import { scoredAtWords } from '@/lib/score-words';
import type { SignalRow } from '@/types/scanner';
import { KIND, KIND_SLOT, companyOf, companyRowLine, marketRowLine, openedTitle, plainDescription, quarterOf, sourceWords, type CalendarNames } from './words';
import { ScoreLabel } from '@/components/track-record/ScoreLabel';

/** The end of the line an event sits on: this week, two weeks or the page's 30 days, whichever is the first to hold it. */
const SPANS = [6, 13, 29] as const;

/** Where the event falls between today and the end of its line, with the days named under it. Null today, once it has passed, and past the page's 30 days. */
function onTheLine(date: string, days: number, today: Date): { at: number; ticks: Array<{ text: string; at: number }> } | null {
  const span = days > 0 ? SPANS.find((end) => days <= end) : undefined;
  if (!span) return null;
  const at = days / span;
  // "Tue 15" within the week, "15 Dec" past it.
  const named = (iso: string) => (span === 6 ? dayLabel(iso).split(' ').slice(0, 2).join(' ') : noYear(iso));
  const end = new Date(today.getTime() + span * 86_400_000).toISOString().slice(0, 10);
  // Tomorrow's name stands a little past its dot, clear of "Today" on a 320 phone. Near the far end the event's own day is named in place of the end's.
  return { at, ticks: [{ text: 'Today', at: 0 }, { text: named(date), at: Math.max(at, 0.25) }, ...(at > 0.7 ? [] : [{ text: named(end), at: 1 }])] };
}

/** The price of the name the event belongs to, as its row on the list prints it, and its last 30 days. */
export type EventPrice = { value?: string; sub?: string; subTone?: 'up' | 'down' | 'flat'; line?: Array<number | null> };

/**
 * An event opened, as explore-calendar-v3.html draws it: Back, "Adobe earnings" over "ADBE · Adobe · Software",
 * then how near it is over a line from today to the day, the name's price with its last 30 days, Quarter, In your
 * book and Score at last scan, one gradient Open, and one source line. A row the calendar holds nothing for is left
 * out. How much it matters, and the link to where the date came from with when it was read, wait one tap deeper.
 */
export function CalendarEventDrawer({
  event, signals, names, events, source = 'sample', todayIso, marketToday, time, price, held, watched, onClose,
}: {
  event: CalendarEvent | null;
  signals: SignalRow[];
  /** Each scanned name's company and group. Without it, the signals' own company is used. */
  names?: CalendarNames;
  events?: CalendarEvent[];
  source?: 'live' | 'sample';
  todayIso?: string;
  /** Each market's own today: a row the reader's day has passed but its market's has not reads "Today in New York". */
  marketToday?: MarketDays;
  time?: string | null;
  /** Left out where the page has no price for the name. */
  price?: EventPrice;
  held?: boolean;
  watched?: boolean;
  onClose: () => void;
}) {
  if (!event) return null;
  const today = new Date(`${todayIso ?? localDayIso(new Date())}T00:00:00Z`);
  const days = daysUntil(event.date, today);
  const macro = macroEventMeta(event);
  const signal = signals.find((s) => s.symbol === event.ticker);
  const scored = signal && !signal.sample && source === 'live' && Number.isFinite(signal.score);
  const companies = names ?? Object.fromEntries(signals.map((s) => [s.symbol, { company: s.companyName }]));
  const sub = event.ticker
    ? [event.ticker, event.type === 'earnings' || event.type === 'ipo' ? companyRowLine(event, companies) : undefined].filter(Boolean).join(' · ')
    : marketRowLine(event);
  const label = days === 0 ? 'Today' : days === 1 ? 'Tomorrow'
    : days < 0 ? (marketToday && stillOnItsMarketDay(event, marketToday) ? todayInMarketWords(event) : `${Math.abs(days)}d ago`)
    : `In ${days} days`;
  const quarter = quarterOf(event);
  const risk = event.ticker && source === 'live' && signal && !signal.sample && events ? eventRiskForTicker(event.ticker, signals, events, today) : null;
  const importance = event.importance.charAt(0).toUpperCase() + event.importance.slice(1);
  const about = event.description ? plainDescription(event.description) : '';
  const linked = source === 'live' ? event.source : undefined;
  const title = openedTitle(event, companies);
  const company = companyOf(event, companies);
  const line = onTheLine(event.date, days, today);
  const clock = time ?? macro?.timeLocal;
  const priced = event.ticker && price?.value !== undefined;
  return (
    <DetailDrawer back open onClose={onClose} title={title} subtitle={sub}>
      {/* The demo tour's dates are made up: said over the card, since the opened view carries no badge. */}
      {source === 'sample' && <p className="flex"><DataMark kind="sample" /></p>}
      <section aria-label={event.type === 'earnings' ? 'Earnings detail' : 'Event details'} className="terminal-panel rounded-panel p-4">
        <HeadlineFigure
          label={event.type === 'earnings' ? `${company ?? event.ticker} reports` : KIND[event.type]}
          value={label}
          note={[dayLabel(event.date), clock].filter(Boolean).join(' · ')}
        />
        {line && (
          <div className="pt-[8px]">
            <DatesLine
              dots={[{ name: 'Today', at: 0, slot: 'own' }, { name: title, at: line.at, slot: KIND_SLOT[event.type] }]}
              ticks={line.ticks}
              label={`${title}: ${dayLabel(event.date)}, ${label.toLowerCase()}`}
            />
          </div>
        )}
      </section>
      {priced && (
        // Under 360px the line has no room and is not drawn, so the words about it go too, as on the list.
        <div className="max-[359px]:[&>section>p]:hidden">
          <ListCard label={`${event.ticker} price`} foot={price.line ? ['Line shows 30 days'] : undefined}>
            <TickerRow symbol={event.ticker!} company={company} value={price.value} sub={price.sub} subTone={price.subTone}
              spark={price.line ? <LineRoom values={price.line} range={oneScale([price.line])} /> : undefined} />
          </ListCard>
        </div>
      )}
      {(quarter || scored || held || watched) && (
        <ListCard label="About this name">
          {quarter && <PlainRow tall name="Quarter" value={quarter} />}
          {(held || watched) && <PlainRow tall name="In your book" value={held && watched ? 'Held, on your watchlist' : held ? 'Held' : 'On your watchlist'} />}
          {scored && <PlainRow tall name="Score at last scan" value={String(signal.score)} second={scoredAtWords(signal.scoredDay)} />}
        </ListCard>
      )}
      {scored && <ScoreLabel />}
      {about && <p className="text-sub leading-relaxed text-ink-2">{about}</p>}
      {macro && (
        <section className="space-y-1">
          <h2 className="text-body font-semibold text-ink">Why it matters</h2>
          <p className="text-sub leading-relaxed text-ink-2">{macro.framing}</p>
          {/* The stored source below links to the same schedule, so this one stands in only when there is none. */}
          {!linked?.url && (
            <a href={macro.sourceUrl} target="_blank" rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1 text-sub text-blue-info underline">
              {macro.sourceLabel} <ArrowUpRight aria-hidden size={16} />
            </a>
          )}
        </section>
      )}
      {event.ticker && (
        <Action wide href={`/tickers/${event.ticker}`}>
          Open {event.ticker}
        </Action>
      )}
      <ListCard label="More about this event">
        <OpeningRow name="How much it matters" second={`${importance} importance`}>
          <KeyValueLine label="Importance" value={importance} />
          {risk ? <KeyValueLine label="Event risk" value={risk.charAt(0).toUpperCase() + risk.slice(1)} /> : null}
        </OpeningRow>
        {/* Not in the render: the link to the source and when it was read, one tap deeper. */}
        {linked && (
          <OpeningRow name="Where this date is from">
            <SourceLink name={linked.name} href={linked.url} readAt={linked.readAt} readDay={linked.dayOnly} className="max-w-full flex-wrap !px-0 !text-xs" />
          </OpeningRow>
        )}
      </ListCard>
      <SourceLine words={source === 'sample' ? 'Sample set - not live events' : [sourceWords(event), price?.value?.trim() ? 'Prices: Yahoo Finance' : null].filter(Boolean).join(' · ') || undefined} />
    </DetailDrawer>
  );
}
