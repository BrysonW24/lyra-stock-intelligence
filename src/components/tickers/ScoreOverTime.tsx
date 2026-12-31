import { ChartOutline } from '@/components/ScreenKitCharts';
import { Sentences } from '@/components/Sentences';
import { TryAgain } from '@/components/TryAgain';
import { formatSessionDay } from '@/lib/format';
import { buildScoreLine, type ScoreRead } from '@/lib/live-signals';
import type { BandEdges } from '@/lib/score-bands';
import { SCORE_DAYS, scoreOverTime } from './score-over-time';
import { ScoreOverTimeCard } from './ScoreOverTimeCard';

const CARD = 'terminal-panel grid gap-[8px] rounded-panel p-[16px]';
const TITLE = <h2 className="text-body font-[650] text-ink">The score over time</h2>;

/** What the card's place shows while the past scores are worked out. */
export function ScoreOverTimeLoading() {
  return (
    <section aria-label="The score over time" aria-busy="true" data-testid="score-over-time-loading" className={CARD}>
      {TITLE}
      <p className="text-small text-ink-3">Working out its past scores.</p>
      <ChartOutline tall={176} />
    </section>
  );
}

/** One read as its card: the line, or why there is none. `read` is null when the prices did not come back. */
export function ScoreOverTimeShown({ read, symbol, today, edges }: { read: ScoreRead | null; symbol: string; today: number; edges: BandEdges }) {
  const line = read ? scoreOverTime(read, symbol, edges) : null;
  if (line) return <ScoreOverTimeCard read={line} today={today} edges={edges} />;
  return (
    <section aria-label="The score over time" data-testid="score-over-time-none" className={CARD}>
      {TITLE}
      <div className="text-sub text-ink-2">
        {read ? (
          <Sentences plain headline="Too few closes for a line." lines={[read.since ? `The first close at the source is ${formatSessionDay(read.since)}.` : false]} />
        ) : (
          <Sentences plain headline="Past scores did not load." lines={["Today's score is not affected."]} />
        )}
      </div>
      {read ? null : <TryAgain />}
    </section>
  );
}

/** A stock's score at each close of the last three months, worked out from the closes it is scored from now. Nothing is stored. */
export async function ScoreOverTime({ symbol, today, edges }: { symbol: string; today: number; edges: BandEdges }) {
  const read = await buildScoreLine(symbol, SCORE_DAYS).catch(() => null);
  return <ScoreOverTimeShown read={read} symbol={symbol} today={today} edges={edges} />;
}
