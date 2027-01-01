import { AppShell } from '@/components/AppShell';
import { RadarList } from '@/components/radar/RadarList';
import { cacheGet } from '@/lib/cache';
import { getDashboardData } from '@/lib/data';
import { themesOf } from '@/lib/emerging-winner/themes';
import { groupsBySymbol } from '@/lib/group-names';
import { readScanList } from '@/lib/market/scan-list';
import { readIndustryMoves } from '@/lib/market/against-industry-read';
import { readPlaces } from '@/lib/research/places-read';
import { readUpTheList } from '@/lib/market/up-the-list-read';
import { readScanLines } from '@/lib/watch-lines';
import { scanWords, stockDots } from '@/lib/market/stock-dots';
import { scanAge } from '@/lib/scan-freshness';
import { parseScoreBand } from '@/lib/score-bands';
import type { ScoreTest } from '@/lib/score-test';
import { fundLine } from '@/lib/score-verdict';
import { TRACK_RECORD_KEPT } from '@/lib/track-record';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const metadata = { title: "Today's scan" };

/** The calendar day of an instant in Sydney, for "Scanned today". */
const sydneyDay = (at: Date) => at.toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });

export default async function RadarPage({ searchParams }: { searchParams: Promise<{ show?: string; band?: string }> }) {
  const { show, band } = await searchParams;
  // The last measured record, from where Track Record keeps it: one small read beside the page's own, which never
  // measures. With no copy there is no line under the count.
  const [data, kept] = await Promise.all([getDashboardData(), cacheGet<{ scoreTest?: ScoreTest | null }>(TRACK_RECORD_KEPT)]);
  // A name with no new price leaves the ranking, and everything counted from it, and is listed under it.
  const ranked = data.signals.filter((signal) => !signal.late);
  const scanned = new Set(ranked.map((signal) => signal.symbol));
  // The scan's own group names (the same as Updates); a name with no group shows its company alone.
  const groups = groupsBySymbol(data.tickers.filter((ticker) => scanned.has(ticker.symbol)));
  // The time the list can vouch for: the newest figure it actually read, never an example's.
  const readAt = ranked.filter((signal) => !signal.sample).map((signal) => signal.lastUpdated).sort().at(-1) ?? null;
  const readToday = readAt !== null && !Number.isNaN(new Date(readAt).getTime()) && sydneyDay(new Date(readAt)) === sydneyDay(new Date());

  // The dots need Lyra's own scan. Their read isn't waited for: the list is drawn first, and the card says it is reading.
  const live = ranked.filter((signal) => !signal.sample && signal.close > 0);
  const dots = data.mode === 'supabase' && !data.unavailable && live.length > 0
    ? {
        scan: readScanList(live).then((list) => (list && list.rows.length > 0 ? stockDots(list.rows) : null)),
        ...scanWords(live),
      }
    : undefined;

  // Every name the scan is meant to read, so one with no recent row is counted as missing and not just absent.
  const eligible = data.mode === 'supabase' ? data.tickers.filter((ticker) => ticker.isActive && ticker.scanEnabled !== false).map((ticker) => ticker.symbol) : [];
  // Not waited for either. A list with no daily score has no closes to look back over.
  const topEight = !data.unavailable && live.some((signal) => signal.scoredOn === 'daily') ? readUpTheList(live, eligible).catch(() => null) : undefined;

  // Nor is this: an opened name gains its row when the industries are read, and has none if they cannot be.
  const industryMoves = data.mode === 'supabase' && !data.unavailable && live.length > 0
    ? createSupabaseServerClient().then((db) => readIndustryMoves(db, data.tickers, live)).catch(() => ({}))
    : undefined;

  return (
    <AppShell data={data}>
      <div data-follows-text>
        <RadarList
          signals={ranked}
          // Every name taken out of the ranking is listed, whatever the scan's age. The count is said only of a fresh
          // scan: an old or failed one has its own words in the frame.
          late={data.mode === 'supabase' && !data.unavailable ? { names: data.late ?? [], of: data.latestRun.late?.of ?? null, old: scanAge({ ...data.latestRun, late: null }) !== null } : undefined}
          dots={dots}
          topEight={topEight}
          // Not waited for: the list is drawn at once and the 30-day lines join it. It never throws.
          lines={data.unavailable ? undefined : readScanLines(data)}
          industryMoves={industryMoves}
          // Not waited for. Only Lyra's own scan has places: a copy with no store has no evidence to rank.
          places={data.mode === 'supabase' && !data.unavailable && live.length > 0 ? readPlaces() : undefined}
          groups={groups}
          themes={themesOf([...scanned])}
          portfolioSymbols={data.portfolio.map((holding) => holding.symbol)}
          watchlistSymbols={data.watchlist.map((item) => item.symbol)}
          solo={data.mode !== 'supabase'}
          // How past Strong setups did against the fund, only once the test holds a real result (v4-18).
          fund={data.mode === 'supabase' ? fundLine(kept?.scoreTest) : null}
          mode={data.mode}
          unavailable={data.unavailable === true}
          readAt={readAt}
          readToday={readToday}
          initialShow={show === 'setups' ? 'setups' : undefined}
          // Home's "Scores at a glance" rows open one band; an unknown value is ignored.
          initialBand={parseScoreBand(band) ?? undefined}
          bandEdges={data.thresholds}
        />
      </div>
    </AppShell>
  );
}
