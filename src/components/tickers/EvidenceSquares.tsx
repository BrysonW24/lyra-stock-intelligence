const EACH = Array.from({ length: 100 }, (_, i) => i);

/** One square is one point of the 100: filled for read, an outline for not (mockups/evidence-coverage-v3.html). */
export function EvidenceSquares({ points }: { points: number }) {
  return (
    <svg role="img" aria-label={`${points} of 100 squares filled`} viewBox="0 0 100 100" className="h-[112px] w-[112px] shrink-0 max-[359px]:h-[88px] max-[359px]:w-[88px]">
      {EACH.map((i) => {
        const [x, y] = [(i % 10) * 10, Math.floor(i / 10) * 10];
        return i < points
          ? <rect key={i} data-square="read" x={x + 1} y={y + 1} width={8} height={8} rx={2} className="fill-series-1" />
          : <rect key={i} data-square="not" x={x + 1.5} y={y + 1.5} width={7} height={7} rx={2} className="fill-none stroke-ink-3" strokeWidth={1} />;
      })}
    </svg>
  );
}

/** The squares beside their figure. */
export function PointsRead({ label, points }: { label: string; points: number }) {
  return (
    <div className="flex items-center gap-[16px] max-[359px]:gap-[12px]">
      <EvidenceSquares points={points} />
      <p className="min-w-0">
        <span className="block text-xs font-semibold uppercase tracking-[0.08em] text-ink-3">{label}</span>{' '}
        <span className="mt-[2px] block whitespace-nowrap text-figure font-bold leading-[1.1] tracking-[-0.02em] tabular-nums text-ink max-[359px]:text-[28px]">{points} of 100</span>{' '}
        <span className="mt-[2px] block text-sub text-ink-3">points of evidence</span>
      </p>
    </div>
  );
}
