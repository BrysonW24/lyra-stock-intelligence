import { AppShell } from '@/components/AppShell';
import { dayMove } from '@/lib/day-move';
import { groupsBySymbol } from '@/lib/group-names';
import type { CurrentSnapshot } from '@/components/research/ResearchQueueView';
import { SavedViews } from '@/components/research/SavedViews';
import { getDashboardData } from '@/lib/data';

export const metadata = { title: 'Saved' };

export default async function SavedPage({ searchParams }: { searchParams?: Promise<{ show?: string | string[]; question?: string | string[] }> } = {}) {
  const { show, question } = (await searchParams) ?? {};
  const data = await getDashboardData();
  const current: Record<string, CurrentSnapshot> = {};
  const groups = groupsBySymbol(data.tickers ?? []);
  for (const s of data.signals) {
    // A sample close is not the current price: that name shows no current figure.
    if (s.sample) continue;
    // The scan's own move for the day, or null when it was not read: a missing move is never a flat day.
    const dayChangePct = dayMove(s.symbol, { signal: s })?.pct ?? null;
    current[s.symbol] = { score: s.score, scoreDelta: s.scoreDelta, close: s.close, dayChangePct, closeAt: s.lastUpdated, priceDay: s.priceDay, priceFinal: s.priceFinal, scoreDay: s.scoredDay, companyName: s.companyName, status: s.status, group: groups[s.symbol] };
  }

  return (
    <AppShell data={data}>
      <SavedViews
        // A link from one view to another starts the new one afresh.
        key={`${String(show)}:${String(question)}`}
        show={show === 'questions' || show === 'archive' ? show : 'names'}
        question={typeof question === 'string' && question ? question : undefined}
        current={current}
        watchlist={data.watchlist.map((row) => row.symbol.toUpperCase())}
        mode={data.mode}
        unavailable={Boolean(data.unavailable)}
      />
    </AppShell>
  );
}
