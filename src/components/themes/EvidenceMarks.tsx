import { TickerLogo } from '@/components/TickerLogo';
import type { EvidenceCompany, EvidenceState } from '@/lib/new-evidence';
import { tickerLogoSources } from '@/lib/ticker-logos';

/** The order a strip is drawn in, and what each square says. Its shape says it as well as its colour. */
export const EVIDENCE_MARKS: { state: EvidenceState; key: string; said: string }[] = [
  { state: 'new', key: 'New', said: 'new' },
  { state: 'question', key: 'Question', said: 'open question' },
  { state: 'old', key: 'Over a year', said: 'over a year old' },
  { state: 'no-source', key: 'No source', said: 'no source' },
  { state: 'current', key: 'Under a year', said: 'under a year old' },
];

const SIDE = 14;
const STEP = SIDE + 3;

function Mark({ state, x = 0 }: { state: EvidenceState; x?: number }) {
  if (state === 'new') {
    return (
      <>
        <rect x={x} width={SIDE} height={SIDE} rx={3} className="fill-blue" />
        <path d={`M${x + 7} 3.5v7M${x + 3.5} 7h7`} className="stroke-panel" strokeWidth={2} strokeLinecap="round" />
      </>
    );
  }
  if (state === 'question') {
    return (
      <>
        <circle cx={x + 7} cy={7} r={7} className="fill-pending" />
        <path d={`M${x + 5} 5.6a2.1 2.1 0 1 1 2.9 2q-.9.4-.9 1.2`} className="fill-none stroke-panel" strokeWidth={1.5} strokeLinecap="round" />
        <circle cx={x + 7} cy={10.9} r={0.9} className="fill-panel" />
      </>
    );
  }
  if (state === 'old') return <rect x={x + 1} y={1} width={12} height={12} rx={3} className="fill-accent-tint stroke-accent" strokeWidth={1.75} />;
  if (state === 'no-source') return <rect x={x + 1} y={1} width={12} height={12} rx={3} className="fill-none stroke-ink-3" strokeWidth={1.5} strokeDasharray="2.6 2.2" />;
  return <rect x={x} width={SIDE} height={SIDE} rx={3} className="fill-teal" />;
}

/** One square a company, in one line. A theme with more than fits is drawn smaller, never cut. */
export function EvidenceStrip({ companies }: { companies: EvidenceCompany[] }) {
  const groups = EVIDENCE_MARKS.map((mark) => ({ ...mark, count: companies.filter(({ state }) => state === mark.state).length })).filter(({ count }) => count > 0);
  const marks = groups.flatMap(({ state, count }) => Array.from({ length: count }, () => state));
  const width = Math.max(SIDE, marks.length * STEP - 3);
  return (
    <svg role="img" aria-label={groups.map(({ count, said }) => `${count} ${said}`).join(', ')} width={width} height={SIDE} viewBox={`0 0 ${width} ${SIDE}`} className="block max-w-full">
      {marks.map((state, at) => <Mark key={at} state={state} x={at * STEP} />)}
    </svg>
  );
}

/** What the squares mean. `only` names the ones a card draws; without it, all five in the drawing's order. */
export function EvidenceKeys({ only = ['new', 'question', 'old', 'current', 'no-source'] }: { only?: EvidenceState[] }) {
  return (
    <ul aria-label="What a square means" className="flex flex-wrap gap-x-[12px] gap-y-[4px] text-small text-ink-2">
      {only.map((state) => (
        <li key={state} className="inline-flex min-h-[24px] items-center gap-[6px]">
          <svg aria-hidden width={SIDE} height={SIDE} viewBox={`0 0 ${SIDE} ${SIDE}`} className="shrink-0"><Mark state={state} /></svg>
          {EVIDENCE_MARKS.find((mark) => mark.state === state)!.key}
        </li>
      ))}
    </ul>
  );
}

/** A company's logo, or its whole ticker where Lyra holds no logo: here no ticker is printed beside it. */
export function EvidenceLogo({ symbol, name, size }: { symbol: string; name: string; size: 32 | 36 | 44 }) {
  if (tickerLogoSources(symbol, size).length > 0) return <TickerLogo symbol={symbol} companyName={name} size={size} drawn />;
  return (
    <span aria-hidden data-ticker-mark data-keeps-size className="grid shrink-0 place-items-center rounded-control border border-line-strong bg-well text-small font-bold text-ink-2" style={{ minWidth: size, height: size, paddingInline: size === 44 ? 4 : 0 }}>
      {symbol}
    </span>
  );
}

/** The round badge on a logo that says why the company is in the list. */
export function EvidenceBadge({ state }: { state: 'new' | 'question' }) {
  return (
    <span role="img" aria-label={state === 'new' ? 'New' : 'Question'} className={`absolute -bottom-[6px] -right-[8px] grid h-[20px] w-[20px] place-items-center rounded-full border-2 border-panel ${state === 'new' ? 'bg-blue' : 'bg-pending'}`}>
      <svg aria-hidden width={14} height={14} viewBox="0 0 14 14"><Mark state={state} /></svg>
    </span>
  );
}
