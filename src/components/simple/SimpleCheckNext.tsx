'use client';

import { useEffect, useMemo, useState } from 'react';
import { ListChecks } from 'lucide-react';
import { hourlyMark } from '@/components/HourlyBarsMark';
import { TickerRow } from '@/components/ScreenKit';
import { SimpleSection } from '@/components/simple/SimpleSection';
import { loadOnboardingSummary } from '@/lib/onboarding-summary';
import { companyLine, sharedSession } from '@/lib/home-words';
import { reportsToday } from '@/lib/own-reports';
import { dayInWords } from '@/lib/local-day';
import { listingDay } from '@/lib/price-as-of';
import { STRONG_SCORE } from '@/lib/score-bands';
import { comparedDelta } from '@/lib/score-comparison';
import { isKnown } from '@/lib/score-words';
import { reportNextActions } from '@/lib/today';
import type { CalendarEvent } from '@/lib/calendar';
import type { DashboardData, PortfolioHolding, SignalRow, WatchlistRow } from '@/types/scanner';
import { withRisk } from '@/lib/loss-mark';
import { computeNextBestActions, type NbaHolding, type NbaProfile, type NbaSignal, type NbaWatch, type NextAction } from '@/lib/next-best-actions';

/** Home shows this many. */
const SHOWN = 3;

type Held = NbaHolding & Partial<Pick<PortfolioHolding, 'priceBarDay' | 'priceSessionDate' | 'priceAsOf' | 'priceSource'>>;

/** This percentage is from all the lots of the same name. Only name a price day they share. */
function costReading(lots: Held[]): string {
  const days = new Set(lots.map((lot) => lot.priceBarDay ?? lot.priceSessionDate ?? listingDay(lot.symbol, lot.priceAsOf)));
  const [day] = days;
  const when = days.has(null) || !day ? 'price date unavailable' : days.size > 1 ? 'mixed price dates' : dayInWords(day);
  const feeds = new Set(lots.map((lot) => lot.priceSource));
  const [feed] = feeds;
  return `${feeds.size === 1 && feed ? feed : 'Your holdings'} · ${when}`;
}

type Scored = NbaSignal & { scoreDelta?: number | null } & Partial<Pick<SignalRow, 'scoredOn' | 'dailyComparison' | 'scoredDay' | 'priceDay' | 'lastUpdated' | 'sample'>>;
type Watched = NbaWatch & Partial<Pick<WatchlistRow, 'priceAsOf' | 'priceBarDay' | 'priceSessionDate' | 'priceFinal'>>;

/** A session as a row names it: "Fri", "Fri 11 Dec" once it is a week old, or "Today" while it is still open. */
const shortDay = (session: { open: boolean; day: string } | null): string | undefined =>
  session ? (session.open ? 'Today' : /\d/.test(session.day) ? session.day : session.day.slice(0, 3)) : undefined;

/**
 * The day of the figure a row states: a score's is the close it counts to, which stays yesterday's while today's
 * session is open, and a price level's is the watched price's own.
 */
function dayOf(action: NextAction, signal: Scored | undefined, watch: Watched | undefined): string | undefined {
  if (action.kind === 'watch_setup' && signal) return shortDay(sharedSession([{ symbol: signal.symbol, sample: signal.sample, sessionDate: signal.scoredDay ?? signal.priceDay, lastUpdated: signal.lastUpdated }]));
  if (action.kind === 'approaching_target' && watch) {
    return shortDay(sharedSession([{ symbol: watch.symbol, sessionDate: watch.priceSessionDate, priceDay: watch.priceBarDay, asOf: watch.priceAsOf, priceFinal: watch.priceFinal }]));
  }
  return undefined;
}

/**
 * One short fact for the row's right side: the day of the close it is from, then what happened. None says what
 * to do. "Now strong" is only for a name whose score crossed the strong line at that scan; one that was already
 * past it is "Strong". A loss against cost is a figure, not a dated event, so it keeps its percentage.
 */
function rowFact(action: NextAction, day: string | undefined, signal: Scored | undefined): { value?: string; sub?: string; tone?: 'down' } {
  if (action.kind === 'review_position') {
    const pct = action.title.match(/down ([\d.]+)%/)?.[1];
    return pct ? { value: `-${pct}%`, sub: 'Against cost', tone: 'down' } : { value: 'Against cost' };
  }
  if (action.kind === 'approaching_target') {
    const hit = action.title.includes(' is at ');
    return day ? { value: day, sub: hit ? 'Hit level' : 'Near level' } : { value: hit ? 'At your level' : 'Near your level' };
  }
  if (action.kind === 'watch_setup' && day && signal && isKnown(signal.score)) {
    const delta = comparedDelta({ ...signal, scoreDelta: signal.scoreDelta ?? null });
    const crossed = isKnown(delta) && signal.score >= STRONG_SCORE && signal.score - delta < STRONG_SCORE;
    return { value: day, sub: crossed ? 'Now strong' : 'Strong' };
  }
  return {};
}

/**
 * "What to check next" on Home, as home-widgets-money.html draws it: the same deterministic ranking
 * as before (next-best-actions.ts), in the facts-only wording Today uses (reportNextActions), as
 * ticker rows that open the name. Only actions about a name are rows; the watchlist and paper-bot
 * prompts are not facts about one. Adding a name to the watchlist is on that name's page. A held or
 * watched name that reports today comes after any past the reader's loss line, and before the rest.
 */
export function SimpleCheckNext({
  signals,
  portfolio,
  watchlist,
  tickers = [],
  events = null,
  riskComfort,
}: {
  signals: Scored[];
  portfolio: Held[];
  watchlist: Watched[];
  /** For the industry beside the company. */
  tickers?: DashboardData['tickers'];
  /** The calendar's dates, or null when it was not read: then no row says a name reports. */
  events?: CalendarEvent[] | null;
  /** The account's own risk setting, null for none set. Left out, the one saved in this browser is used. */
  riskComfort?: string | null;
}) {
  const [profile, setProfile] = useState<NbaProfile | null>(null);
  useEffect(() => {
    const s = loadOnboardingSummary();
    if (s) setProfile({ experienceLevel: s.experienceLevel, riskComfort: s.riskComfort, watchlistCount: s.watchlistCount, portfolioCount: s.portfolioCount });
  }, []);
  const rows = useMemo(
    () => reportNextActions(computeNextBestActions({ signals, portfolio, watchlist, profile: withRisk(profile, riskComfort) }, 5)).filter((a) => a.symbol && a.kind !== 'add_watchlist'),
    [signals, portfolio, watchlist, profile, riskComfort],
  );
  const scores = new Map(signals.map((s) => [s.symbol, s]));
  const watches = new Map(watchlist.map((w) => [w.symbol, w]));
  const reporting = events ? reportsToday(new Date(), events, [...portfolio.map((h) => h.symbol), ...watchlist.map((w) => w.symbol)]) : [];
  const urgent = rows.filter((a) => a.kind === 'review_position');
  // One row a name: its loss first, then its report, then anything else about it.
  const listed = new Set(urgent.map((a) => a.symbol));
  const reports = reporting.filter((symbol) => !listed.has(symbol));
  const rest = rows.filter((a) => a.kind !== 'review_position' && !listed.has(a.symbol) && !reporting.includes(a.symbol as string));

  const card = (sub: string | undefined, children?: React.ReactNode) => (
    <SimpleSection title="What to check next" icon={ListChecks} sub={sub} rows>
      {children}
    </SimpleSection>
  );
  if (rows.length === 0 && reports.length === 0) return card('Nothing new');
  const shown: Array<NextAction | string> = [...urgent, ...reports, ...rest].slice(0, SHOWN);
  return card(undefined, (
    <ul>
      {shown.map((row) => {
        const symbol = typeof row === 'string' ? row : (row.symbol as string);
        const signal = scores.get(symbol);
        const company = signal?.companyName ? companyLine({ tickers }, symbol, signal.companyName) : '';
        const fact: ReturnType<typeof rowFact> = typeof row === 'string' ? { value: 'Today', sub: 'Earnings' } : rowFact(row, dayOf(row, signal, watches.get(symbol)), signal);
        // With no day to name, a setup shows its score and band instead.
        const scored = typeof row !== 'string' && row.kind === 'watch_setup' && !fact.value && signal && isKnown(signal.score) ? signal.score : undefined;
        const credit = typeof row === 'string' ? null
          : row.kind === 'review_position' ? costReading(portfolio.filter((lot) => lot.symbol === symbol))
          : row.kind === 'watch_setup' ? (signal?.sample ? 'Sample score' : fact.value ? 'Lyra scan' : 'Lyra scan · date unavailable')
          : null;
        return (
          <TickerRow
            key={typeof row === 'string' ? `reports-${row}` : row.id}
            symbol={symbol}
            company={company || undefined}
            score={scored}
            word={scored !== undefined}
            note={credit ? (
              <>
                <span className="block break-words text-xs text-ink-3">{credit}</span>
                {scored !== undefined ? hourlyMark(signal) : null}
              </>
            ) : undefined}
            value={fact.value}
            sub={fact.sub}
            tone={fact.tone ?? 'flat'}
            href={`/tickers/${symbol}`}
            prefetch={false}
          />
        );
      })}
    </ul>
  ));
}
