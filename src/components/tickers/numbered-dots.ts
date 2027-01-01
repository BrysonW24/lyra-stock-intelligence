import type { ChartPin } from '@/components/ScreenKitCharts';
import type { DoingView } from '@/components/tickers/how-it-is-doing';
import { dayWords, type NewItem } from '@/components/tickers/what-is-new';
import { whereADotSits, type ChartSessions } from '@/components/tickers/where-a-dot-sits';

/**
 * The numbered dots on the stock page's price line, and the number each row under What is new starts with
 * (mockups/ticker-v3.html, "The dots"). Pure: it reads no clock.
 *
 * - Every quarter's results that have a place on the line, and the five newest of anything else. Where an item sits is `whereADotSits`; one it cannot place
 *   keeps its row and has no number.
 * - Dots too close to press one without the other share one, and their rows carry its number. It is on the results' day when
 *   results are among them, so a quarter never loses its dot to a purchase beside it, and on the newest item's day when not.
 * - Two quarters' results closer than that, about 54 sessions of a year, share one too, on the newer one's day. A year's
 *   results announced in March and the next quarter's in May do. The dot lists both when it is opened.
 * - The dots are numbered from 1, the oldest, with none left out: a shared dot is one number.
 * - Numbers are worked out once, on the longest span, so a row's number does not change with the span. A shorter
 *   span shows the dots that fall in it.
 * - A dot says what happened and when, and never that the price moved because of it.
 */
const MOST = 5;
/** A press area is 44px, and the line is 206px on the narrowest phone, 320px wide: closer than this share of the line and two dots share one. */
export const TOO_CLOSE = 44 / 206;

export interface NumberedDot {
  number: number;
  /** The session it sits on (YYYY-MM-DD). */
  session: string;
  title: string;
  detail: string;
  /** The filing or the award on its source's own site: what the dot's row opens, or for results the notice that gives their day. */
  href?: string;
}

export interface NumberedDots {
  dots: NumberedDot[];
  /** The number each row starts with, by the row's id. A row that is not here has no dot. */
  rows: Record<string, number>;
}

const NONE: NumberedDots = { dots: [], rows: {} };

/** The day on the chart as a place in the view's own line, or -1 when the view does not reach it. */
export function placeIn(view: DoingView, dates: readonly string[], session: string): number {
  const last = dates.indexOf(view.through);
  const place = dates.indexOf(session) - (last - view.own.length + 1);
  return last >= 0 && dates.includes(session) && place >= 0 && place < view.own.length ? place : -1;
}

/**
 * "11 Sep · US$48m reported, read 24 Dec": the item's own day, then its amount when the source gave one. Results have a
 * dot only when their announcement has a time, and say so. A dot on a later day than the item's own says
 * which day and why: "Announced 12 Nov, first close after it 13 Nov · US$412m".
 */
const whenOf = (item: NewItem, session: string) => `${item.kind === 'results' ? 'Announced ' : ''}${dayWords(item.day)}${session > item.day ? `, first close after it ${dayWords(session)}` : ''}`;
const detailOf = (item: NewItem, session: string) => [whenOf(item, session), item.value ? `${item.value}${item.valueNote ? ` ${item.valueNote}` : ''}` : ''].filter(Boolean).join(' · ');

/** `items` newest first, as `whatIsNew` gives them; `longest` is the longest span the card offers. */
export function numberDots(items: readonly NewItem[], longest: DoingView | undefined, sessions: ChartSessions, symbol: string): NumberedDots {
  if (!longest) return NONE;
  const placed = items
    .flatMap((item) => {
      const spot = item.dated ? whereADotSits(item.dated, sessions, symbol) : null;
      const place = spot?.placed ? placeIn(longest, sessions.dates, spot.session) : -1;
      return spot?.placed && place >= 0 ? [{ item, session: spot.session, place }] : [];
    })
    .sort((a, b) => b.place - a.place);
  const results = placed.filter(({ item }) => item.kind === 'results');
  const others = placed.filter(({ item }) => item.kind !== 'results').slice(0, MOST);
  // Each with the rows that share it. Results take their places first.
  const shared: Array<{ item: NewItem; session: string; place: number; ids: string[] }> = [];
  for (const { item, session, place } of [...results, ...others]) {
    const apart = (dot: { place: number }) => Math.abs(dot.place - place) / (longest.own.length - 1);
    const near = shared.filter((dot) => apart(dot) < TOO_CLOSE).sort((a, b) => apart(a) - apart(b))[0];
    if (near) near.ids.push(item.id);
    else shared.push({ item, session, place, ids: [item.id] });
  }
  shared.sort((a, b) => a.place - b.place);
  const dots = shared.map(({ item, session }, index) => ({ number: index + 1, session, title: item.short ?? item.title, detail: detailOf(item, session), href: item.dotHref ?? item.href }));
  return { dots, rows: Object.fromEntries(shared.flatMap(({ ids }, index) => ids.map((id) => [id, index + 1]))) };
}

/** The dots one span shows, each at its place in that span's own line, oldest first. */
export function pinsOn(view: DoingView, dots: readonly NumberedDot[], dates: readonly string[]): ChartPin[] {
  return dots.flatMap(({ number, session, title, detail, href }) => {
    const at = placeIn(view, dates, session);
    return at < 0 ? [] : [{ at, number, title, detail, href }];
  });
}
