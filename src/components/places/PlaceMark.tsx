import { KINDS } from '@/components/places/words';
import type { Factor } from '@/lib/research/factors';

const SIDE = 8;
const STEP = 10;

/** One square for each kind of evidence, in the ranking's own order: filled for read, an outline for not read yet. */
export function PlaceMark({ missing }: { missing: readonly Factor[] }) {
  return (
    <svg role="img" aria-label={`${KINDS.length - missing.length} of ${KINDS.length} kinds read`} width={88} height={SIDE} viewBox={`0 0 88 ${SIDE}`} className="shrink-0">
      {KINDS.map((factor, at) => <Square key={factor} x={at * STEP} read={!missing.includes(factor)} />)}
    </svg>
  );
}

function Square({ x, read }: { x: number; read: boolean }) {
  return read
    ? <rect data-square="read" x={x} y={0} width={SIDE} height={SIDE} rx={2} className="fill-series-1" />
    : <rect data-square="not" x={x + 0.75} y={0.75} width={6.5} height={6.5} rx={1.5} strokeWidth={1.5} className="fill-none stroke-ink-3" />;
}

/** What the two squares mean, once for each list. */
export function PlaceKey() {
  return (
    <ul aria-label="What the squares mean" className="flex flex-wrap gap-x-[12px] gap-y-[4px] text-small text-ink-2">
      {([['Read', true], ['Not read yet', false]] as const).map(([name, read]) => (
        <li key={name} className="inline-flex items-center gap-[6px]">
          <svg aria-hidden width={SIDE} height={SIDE} viewBox={`0 0 ${SIDE} ${SIDE}`} className="shrink-0"><Square x={0} read={read} /></svg>
          {name}
        </li>
      ))}
    </ul>
  );
}
