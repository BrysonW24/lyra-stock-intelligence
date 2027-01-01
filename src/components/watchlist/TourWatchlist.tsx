'use client';

import { AddName } from '@/components/watchlist/AddName';
import { SoloWatchlistMetrics } from '@/components/watchlist/LocalWatchRules';
import { WatchlistCounts } from '@/components/watchlist/WatchlistCounts';
import { WatchlistHeading } from '@/components/watchlist/WatchlistIntro';
import { WatchTriggers } from '@/components/watchlist/WatchTriggers';
import { withLateRows } from '@/components/watchlist/late-rows';
import { useTourNames } from '@/components/watchlist/useTourNames';
import type { TourShown } from '@/lib/looking-around';
import type { LateName, SignalRow, WatchlistRow } from '@/types/scanner';

/**
 * Watchlist on Look around. look-around-v3.html gives it the Sample tag and no switch, so it is a short sample list
 * that says so until the visitor adds a name, and then it is theirs. A sample name has no level, and nothing to edit,
 * remove or be alerted on.
 */
export function TourWatchlist({ sample, signals, late, groups, simple, start }: {
  sample: WatchlistRow[];
  signals: SignalRow[];
  late?: readonly LateName[];
  groups?: Readonly<Record<string, string>>;
  simple: boolean;
  start: TourShown;
}) {
  const mine = useTourNames(start) === 'mine';
  return (
    <>
      <WatchlistHeading sample={!mine} />
      {mine ? <SoloWatchlistMetrics signals={signals} late={late} simple={simple} /> : <WatchlistCounts rows={withLateRows(sample, late)} simple={simple} />}
      <WatchTriggers
        key={mine ? 'mine' : 'sample'}
        rows={mine ? [] : sample.map((row) => ({ ...row, watchOnly: true, notes: '' }))}
        signals={signals}
        late={late}
        soloMode={mine}
        hostedScores
        simple={simple}
        groups={groups}
      />
      {/* Under the names, as on the reader's own list. Over the sample the form stays open: those names are not the visitor's. */}
      <AddName names={start === 'mine' ? undefined : 0} onTour />
    </>
  );
}
