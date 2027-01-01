import { HeadlineFigure, ListCard, PlainRow } from '@/components/ScreenKit';
import type { ComparedPart, FilingComparison } from '@/lib/sec/filing-comparison';
import { againstWords, countWords, counts } from './changes-words';

const BAR = 46;
/** Something changed, so something is coloured: never less than this. */
const LEAST = 3;

/** One report as a page of bars, one a part, each coloured by the share of its words that differ. */
function Sheet({ parts, side, x }: { parts: ComparedPart[]; side: 'removed' | 'added'; x: number }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <rect x="1" y="1" width="58" height={parts.length * 12 + 8} rx="5" className="fill-panel stroke-line-strong" />
      {parts.map((part, at) => {
        const y = 6 + at * 12;
        if (part.state === 'unmatched') return <rect key={part.id} x="7" y={y} width={BAR} height="8" rx="2" strokeDasharray="3 2" className="fill-none stroke-ink-3" />;
        return (
          <g key={part.id}>
            <rect x="7" y={y} width={BAR} height="8" rx="2" className="fill-line-strong" />
            {part[side] > 0 ? <rect x="7" y={y} width={Math.max(LEAST, part[side] * BAR)} height="8" rx="2" className={side === 'added' ? 'fill-series-1' : 'fill-series-2'} /> : null}
          </g>
        );
      })}
    </g>
  );
}

/** On a yearly or quarterly report's page: how many parts changed since the one a year before (filing-compare-v3.html, frame 1). */
export function ChangedCard({ comparison }: { comparison: FilingComparison }) {
  const { parts, form, accession, state } = comparison;
  const { all, changed, unmatched } = counts(parts);
  // Beside the picture there is room for a short figure only: "No words changed" at this size runs past the card at 320.
  const { figure, short } = !changed && !unmatched ? { figure: `None of ${all}`, short: 'parts' } : countWords(parts);
  const compared = state === 'compared';
  return (
    <ListCard title={form === '10-K' ? 'Against last year’s report' : 'Against the same quarter last year'}>
      {compared ? (
        <li data-name-row className="flex items-center gap-[12px] py-[12px] min-[360px]:gap-[16px]">
          <svg role="img" aria-label={`Two reports side by side: ${figure} ${short} changed${unmatched ? `, ${unmatched} not matched` : ''}`} viewBox={`0 0 136 ${parts.length * 12 + 10}`} className="w-[119px] shrink-0 min-[360px]:w-[153px]">
            <Sheet parts={parts} side="removed" x={0} />
            <Sheet parts={parts} side="added" x={76} />
          </svg>
          <HeadlineFigure label="Changed" value={figure} note={short} />
        </li>
      ) : null}
      <PlainRow
        name={compared ? 'See what changed' : state === 'no_earlier' ? 'No earlier report to set it against' : 'Not compared'}
        second={compared ? 'Each part, side by side' : state === 'no_earlier' ? undefined : `With ${againstWords(form)}`}
        href={`/filings/${accession}/changes`}
        chevron
        tall
      />
    </ListCard>
  );
}
