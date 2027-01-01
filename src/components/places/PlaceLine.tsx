import { Sentences } from '@/components/Sentences';
import { PlaceMark } from '@/components/places/PlaceMark';
import type { PlacesRead } from '@/components/places/usePlaces';
import { KINDS, THIN, placeText, readText } from '@/components/places/words';
import { HORIZON } from '@/components/tickers/evidence-words';

/**
 * A company's place under its row: nine squares, then "18th of 98 · 75 of 100 read". No list
 * is in its order. While the places are read it is an empty line of the same height, so the rows do not
 * move when they arrive; where they did not load there is no line, and the switch says so.
 */
export function PlaceLine({ symbol, read: { state, places, view } }: { symbol: string; read: PlacesRead }) {
  if (state === 'waiting') return <span aria-hidden data-place="waiting" className="block h-[20px]" />;
  if (!places) return null;
  const company = places.companies[symbol];
  const place = placeText(places, symbol, view);
  const read = readText(company, view);
  const kinds = company ? KINDS.length - company.missing.length : 0;
  return (
    <span data-place={place ? 'placed' : 'none'} className="block">
      {/* Where the words do not fit beside the squares, at 320 wide, they go under them whole. */}
      <span className="flex min-h-[20px] flex-wrap items-center gap-x-[8px] gap-y-[4px] text-small tabular-nums text-ink-2">
        {company ? <PlaceMark missing={company.missing} /> : null}
        <span className="min-w-0">
          <span className="sr-only">{` Place ${HORIZON[view].under}: `}</span>
          {place ? <b className="font-semibold text-ink">{place}</b> : 'Not placed yet'}
          {read ? ` · ${read}` : null}
        </span>
      </span>
      {place && kinds <= THIN ? (
        <span data-thin className="mt-[2px] block text-small text-ink-3">
          <Sentences plain headline={`${kinds} of ${KINDS.length} kinds read.`} lines={['A gap counts as the middle, so this place can move a lot.']} />
        </span>
      ) : null}
    </span>
  );
}
