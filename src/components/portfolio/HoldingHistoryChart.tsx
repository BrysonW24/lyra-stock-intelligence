'use client';

/**
 * The shares held, by the day each change was saved (holding-history-v3.html): a line that steps on that day and is
 * level between, since nothing is known of the days between. A day stands at its own place in time, so two saves a day
 * apart are never drawn as far apart as two a year apart. The figures come from `symbolHistory`.
 */
import { FootDays, PinKeys, PinShape, scaleFor, seriesLook, type PinKind } from '@/components/ScreenKitCharts';
import { formatShares } from '@/lib/format';
import { lineWords, shortDay, type SharesLine, type SharesStep } from '@/lib/holding-history';
import { writtenDay } from '@/lib/local-day';

const PIN: Record<SharesStep['mark'], PinKind> = { added: 'buy', changed: 'insider' };
const WORD = { buy: 'Added', insider: 'Changed' } as const;
const DAY_MS = 86_400_000;
/** Under this many days the middle date would meet the two at the ends. */
const ROOM_FOR_A_MIDDLE = 14;
const at = (day: string) => Date.parse(`${day}T12:00:00Z`);
/** "24", "1,500", and "25K" from ten thousand, so the figure fits beside the plot. */
const markWords = (value: number) => (value < 10_000 ? formatShares(value) : value.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 }));

export function HoldingHistoryChart({ line, today }: { line: SharesLine; today: string }) {
  const { from, start, steps } = line;
  const length = at(today) - at(from) || 1;
  const x = (day: string) => ((at(day) - at(from)) / length) * 100;
  const { marks, top, bottom } = scaleFor(0, Math.max(start ?? 0, ...steps.map(({ total }) => total)));
  const y = (total: number) => ((top - total) / (top - bottom || 1)) * 100;
  const drawn = steps.map((step) => ({ ...step, left: x(step.day).toFixed(1), down: y(step.total).toFixed(1) }));
  const path = `M0 ${y(start ?? steps[0]!.total).toFixed(1)}${drawn.map(({ left, down }) => `H${left}V${down}`).join('')}H100`;
  const middle = Math.round(length / DAY_MS) >= ROOM_FOR_A_MIDDLE ? [shortDay(new Date(at(from) + length / 2).toISOString().slice(0, 10), today)] : [];
  return (
    <div data-holding-history-chart>
      <div className="pb-[24px] pr-[48px]">
        <div className="relative h-[176px]">
          <svg role="img" aria-label={lineWords(line)} viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
            {marks.map((mark) => (
              <line key={mark} x1="0" x2="100" y1={y(mark).toFixed(1)} y2={y(mark).toFixed(1)} className="stroke-line" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            ))}
            <path data-line="shares" d={path} fill="none" className={seriesLook(0).stroke} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {drawn.map(({ day, mark, left, down }) => (
            <span key={day} aria-hidden data-pin={mark} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${left}%`, top: `${down}%` }}>
              <PinShape kind={PIN[mark]} />
            </span>
          ))}
          {marks.map((mark) => (
            <span key={mark} aria-hidden className="absolute left-full -translate-y-1/2 whitespace-nowrap pl-[10px] text-small tabular-nums text-ink-3" style={{ top: `${y(mark).toFixed(1)}%` }}>
              {markWords(mark)}
            </span>
          ))}
          <FootDays days={[shortDay(from, today), ...middle, writtenDay(today)]} />
        </div>
      </div>
      <PinKeys kinds={(['buy', 'insider'] as const).filter((kind) => steps.some(({ mark }) => PIN[mark] === kind))} label="Marks on the line" words={WORD} />
    </div>
  );
}
