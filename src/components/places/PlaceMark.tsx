import { KINDS } from '@/components/places/words';
import type { Factor } from '@/lib/research/factors';

const SIDE = 8;
/** The squares' side, the step from one to the next, and the whole mark's width: small under a row, large on a card of its own. */
const SIZE = { small: { side: SIDE, step: 10, width: 88 }, large: { side: 14, step: 17, width: 150 } } as const;

/** One square for each kind of evidence, in the ranking's own order: filled for read, an outline for not read yet. */
export function PlaceMark({ missing, size = 'small' }: { missing: readonly Factor[]; size?: keyof typeof SIZE }) {
  const { side, step, width } = SIZE[size];
  return (
    <svg role="img" aria-label={`${KINDS.length - missing.length} of ${KINDS.length} kinds read`} width={width} height={side} viewBox={`0 0 ${width} ${side}`} className="shrink-0">
      {KINDS.map((factor, at) => <Square key={factor} x={at * step} side={side} read={!missing.includes(factor)} />)}
    </svg>
  );
}

function Square({ x, side, read }: { x: number; side: number; read: boolean }) {
  return read
    ? <rect data-square="read" x={x} y={0} width={side} height={side} rx={2} className="fill-series-1" />
    : <rect data-square="not" x={x + 0.75} y={0.75} width={side - 1.5} height={side - 1.5} rx={1.5} strokeWidth={1.5} className="fill-none stroke-ink-3" />;
}

/** What the two squares mean, once for each list. */
export function PlaceKey() {
  return (
    <ul aria-label="What the squares mean" className="flex flex-wrap gap-x-[12px] gap-y-[4px] text-small text-ink-2">
      {([['Read', true], ['Not read yet', false]] as const).map(([name, read]) => (
        <li key={name} className="inline-flex items-center gap-[6px]">
          <svg aria-hidden width={SIDE} height={SIDE} viewBox={`0 0 ${SIDE} ${SIDE}`} className="shrink-0"><Square x={0} side={SIDE} read={read} /></svg>
          {name}
        </li>
      ))}
    </ul>
  );
}
