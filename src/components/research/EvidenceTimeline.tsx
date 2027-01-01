import { noYear, localDayIso } from '@/lib/local-day';
import { count, newOnes, type ResearchQuestion } from '@/lib/research-questions';

const at = (day: string) => Date.parse(`${day.slice(0, 10)}T00:00:00Z`);
/** The dots keep clear of the card's edges. */
const EDGE = 4;

/** "2 back it" and "1 weakens it". */
export function sideWords(item: ResearchQuestion): [backs: string, weakens: string] {
  const [backs, weakens] = [count(item, 'backs'), count(item, 'weakens')];
  return [`${backs} ${backs === 1 ? 'backs' : 'back'} it`, `${weakens} ${weakens === 1 ? 'weakens' : 'weaken'} it`];
}

/** The line in numbers, said for a reader who does not see it: "2 back it, 2 weaken it, 2 not sorted". */
export function countWords(item: ResearchQuestion): string {
  const fresh = newOnes(item).length;
  return [...sideWords(item), ...(fresh > 0 ? [`${fresh} not sorted`] : [])].join(', ');
}

/**
 * The evidence by day (research-record-v3.html, frame 2): above the line what backs it, below what weakens it, on it
 * what is not sorted yet. It counts and gives no verdict. The words sit beside the colours.
 */
export function EvidenceTimeline({ item, now = new Date() }: { item: ResearchQuestion; now?: Date }) {
  const saved = localDayIso(new Date(item.savedAt));
  const dots = item.evidence.filter((piece) => (piece.side ? piece.side !== 'neither' : !piece.early && !item.closed));
  const end = localDayIso(item.closed ? new Date(item.closed.at) : now);
  const days = [saved, ...dots.map(({ day }) => day)].sort();
  const from = days[0]!;
  const to = [end, days.at(-1)!].sort().at(-1)!;
  const span = Math.max(at(to) - at(from), 1);
  const place = (day: string) => EDGE + ((at(day) - at(from)) / span) * (100 - 2 * EDGE);
  const savedAt = place(saved);
  // The saved day's words take the place of an end's where the two would touch.
  const nearStart = savedAt < 26;
  const nearEnd = savedAt > 74 && from !== to;
  const taken = new Map<string, number>();

  return (
    <div role="img" aria-label={`${countWords(item)}, from ${noYear(from)} to ${noYear(to)}. Saved ${noYear(saved)}.`} data-evidence-line className="relative h-[144px] text-xs text-ink-3">
      <span aria-hidden className="absolute left-0 top-0">Backs it</span>
      <span aria-hidden className="absolute left-0 top-[102px]">Weakens it</span>
      <span aria-hidden className="absolute inset-x-0 top-[63px] h-[2px] bg-line-strong" />
      <span aria-hidden className="absolute top-[20px] h-[80px] border-l border-dashed border-ink-3" style={{ left: `${savedAt}%` }} />
      {dots.map((piece) => {
        const side = piece.side ?? 'new';
        // Those of one day and side sit beside each other, and past six on top of the last, so none leaves the card.
        const spot = `${side}:${Math.round(place(piece.day) / 3)}`;
        const held = taken.get(spot) ?? 0;
        taken.set(spot, held + 1);
        const before = Math.min(held, 5);
        const nudge = place(piece.day) > 70 ? -before * 10 : before * 10;
        const look = side === 'backs' ? 'top-[22px] bg-series-1' : side === 'weakens' ? 'top-[80px] bg-series-2' : 'top-[56px] border-2 border-ink-2 bg-panel';
        return <span key={piece.id} aria-hidden data-dot={side} className={`absolute h-[16px] w-[16px] -translate-x-1/2 rounded-full ${look}`} style={{ left: `calc(${place(piece.day)}% + ${nudge}px)` }} />;
      })}
      {nearStart ? null : <span aria-hidden className="absolute left-0 top-[124px]">{noYear(from)}</span>}
      <span
        aria-hidden
        className={`absolute top-[124px] whitespace-nowrap ${nearStart ? 'left-0' : nearEnd ? 'right-0' : '-translate-x-1/2'}`}
        style={nearStart || nearEnd ? undefined : { left: `${savedAt}%` }}
      >
        {`Saved ${noYear(saved)}`}
      </span>
      {nearEnd || from === to ? null : <span aria-hidden className="absolute right-0 top-[124px]">{noYear(to)}</span>}
    </div>
  );
}
