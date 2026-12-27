import { AgainstIndexChart, PinShape } from '@/components/ScreenKitCharts';

/**
 * The pictures in "How you pick a name", as onboarding-strategy-v3.html draws them. Every one is a made-up shape that
 * shows an idea, never a real share, and the screen says so in words.
 */

/**
 * One sample shape for each of the seven, in percent from where it starts, over six months. `mark` is the place the
 * strategy looks for and `says` names it. Keyed by id: names are copy.
 */
export const SAMPLE_SHAPES: Record<string, { points: number[]; mark: number; says: string }> = {
  'momentum-recovery': { points: [0, -4, -10, -16, -22, -26, -28, -29, -28, -26, -22, -18], mark: 7, says: 'Starts to turn' },
  'oversold-bounce': { points: [0, -2, -5, -20, -32, -37, -39, -30, -22, -24, -21, -20], mark: 6, says: 'Sold off hard' },
  'trend-continuation': { points: [0, 5, 8, 13, 16, 21, 24, 29, 32, 37, 40, 44], mark: 8, says: 'Still climbing' },
  'breakout-watch': { points: [0, 8, -4, 6, -1, 5, 0, 4, 1, 3, 2, 14], mark: 10, says: 'Coiled tight' },
  'overextended-risk': { points: [0, 2, 5, 9, 14, 20, 27, 35, 43, 47, 49, 48], mark: 10, says: 'Run too hot' },
  'earnings-caution': { points: [0, 3, 7, 10, 13, 17, 20, 23, 26, 29, 29, 29], mark: 10, says: 'Goes flat' },
  'high-hype-low-confirmation': { points: [0, 2, 0, 4, 2, 25, 46, 30, 20, 14, 10, 8], mark: 6, says: 'Not backed yet' },
};

/** A thin grey line with no scale. The words beside it say the same, so it is hidden from a screen reader. */
function Shape({ heights, size, ...rest }: { /** 0 is the top of the box and 100 its foot. */ heights: number[]; size: string } & { 'data-swing'?: string; 'data-shape-of'?: string }) {
  const d = heights.map((height, at) => `${at === 0 ? 'M' : 'L'}${((at / (heights.length - 1)) * 100).toFixed(1)} ${height.toFixed(1)}`).join(' ');
  return (
    <svg {...rest} aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className={`shrink-0 overflow-visible text-ink-3 ${size}`}>
      <path d={d} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** One strategy's shape in a row of All seven: 44 by 24, and left out under 360px wide so the name always fits. */
export function StrategyShape({ id }: { id: string }) {
  const shape = SAMPLE_SHAPES[id];
  if (!shape) return null;
  const high = Math.max(...shape.points);
  const low = Math.min(...shape.points);
  return <Shape data-shape-of={id} heights={shape.points.map((value) => ((high - value) / (high - low)) * 100)} size="h-[24px] w-[44px] max-[359px]:hidden" />;
}

/** One wave, drawn at three sizes. It ends as high as it starts, so a bigger swing never reads as a loss. */
const WAVE = [0, -2, -7, -13, -19, -26, -23, -10, 6, 15, 20, 18, 17, 10, 2, 0];
const SWING: Record<string, number> = { steady: 0.12, moderate: 0.6, high: 1.8 };

/** The picture on an answer to "How much volatility?", calm to wild. */
export function SwingPicture({ swing }: { swing: string }) {
  const size = SWING[swing];
  return size === undefined ? null : <Shape data-swing={swing} heights={WAVE.map((value) => 45 - value * size)} size="h-[28px] w-[64px]" />;
}

const percent = (value: number) => `${value > 0 ? '+' : ''}${value}%`;

/** The match as the shape it looks for, with its months and the place it looks for marked. */
export function SampleShapeChart({ id }: { id: string }) {
  const shape = SAMPLE_SHAPES[id];
  if (!shape) return null;
  const { points, mark, says } = shape;
  return (
    <>
      <div className="pl-[16px] pt-[8px]">
        <AgainstIndexChart
          own={points}
          days={['Jul', 'Oct', 'Dec']}
          pins={[{ at: mark, kind: 'results', title: says }]}
          label={`A sample shape over 6 months, not a real share: ${says.toLowerCase()} at ${percent(points[mark]!)}, ends at ${percent(points[points.length - 1]!)}`}
        />
      </div>
      <p className="flex flex-wrap gap-x-[12px] gap-y-[4px] px-[16px] pb-[12px] text-small text-ink-2">
        <span className="inline-flex items-center gap-[6px]"><PinShape kind="results" />{says}</span>
        <span>A sample shape over 6 months</span>
      </p>
    </>
  );
}
