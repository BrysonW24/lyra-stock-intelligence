import { isPreviousTradingDay } from '@/lib/score-comparison';
import { Sentences } from '@/components/Sentences';
import { writtenDay } from '@/lib/local-day';
import { SCORE_COMPONENTS } from '@/lib/score-breakdown';
import type { ScoreBreakdown, SignalRow } from '@/types/scanner';

const names: Record<keyof ScoreBreakdown, string> = {
  rsiScore: 'Selling pressure',
  macdScore: 'Momentum',
  priceLocationScore: 'Price position',
  trendScore: 'Trend',
  volumeScore: 'Trading volume',
};

const signed = (n: number) => n > 0 ? `+${n}` : String(n);

/** Only explain a move when all five contributions reconcile to both displayed scores. */
export function scoreChanges(signal: Pick<SignalRow, 'symbol' | 'score' | 'scoreDelta' | 'scoredOn' | 'scoredDay' | 'sample' | 'scoreBreakdown' | 'dailyComparison'>) {
  const pair = signal.dailyComparison;
  if (!pair || signal.sample || signal.scoredOn !== 'daily' || !isPreviousTradingDay(signal) ||
      signal.score === null || signal.scoreDelta === null) return null;

  const changes = [];
  let sum = 0;
  let delta = 0;
  for (const { key, max } of SCORE_COMPONENTS) {
    const before = pair.before[key];
    const after = signal.scoreBreakdown[key];
    if (before === null || after === null || !Number.isInteger(before) || !Number.isInteger(after)
        || before < 0 || after < 0 || before > max || after > max) return null;
    sum += after;
    delta += after - before;
    changes.push({ key, before, after, points: after - before });
  }
  if (sum !== signal.score || delta !== signal.scoreDelta) return null;
  return { from: pair.from, to: pair.to, delta, changes: changes.sort((a, b) => Math.abs(b.points) - Math.abs(a.points)) };
}

export function ScoreChanges({ signal }: { signal: SignalRow }) {
  const read = scoreChanges(signal);
  if (!read) return null;
  return (
    <details className="rounded-panel border border-line bg-panel px-3 text-sub text-ink">
      <summary className="min-h-11 cursor-pointer py-3 font-semibold">What changed in the score</summary>
      <p className="text-xs text-ink-3">{writtenDay(read.from)} to {writtenDay(read.to)} · Daily closes</p>
      <dl className="my-2">
        {read.changes.map(({ key, before, after, points }) => (
          <div key={key} className="flex flex-wrap items-center justify-between gap-x-3 border-b border-line py-2">
            <dt>{names[key]}</dt>
            <dd className="tabular-nums">{before} to {after} <strong>({signed(points)})</strong></dd>
          </div>
        ))}
      </dl>
      <p className="pb-3"><Sentences plain headline={<>Total {signed(read.delta)} points.</>} lines={['The score measures a setup and cannot predict a return.']} /></p>
    </details>
  );
}
