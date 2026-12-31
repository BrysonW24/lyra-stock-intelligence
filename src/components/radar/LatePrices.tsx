'use client';

import { ChevronRight, Clock3 } from 'lucide-react';
import { useState } from 'react';
import { Action, ICON, ListCard, TickerRow } from '@/components/ScreenKit';
import { Sheet } from '@/components/ScreenKitForms';
import { formatNumber } from '@/lib/format';
import { noYear } from '@/lib/local-day';
import { upToDate } from '@/lib/scan-freshness';
import type { LateName } from '@/types/scanner';

/**
 * The US names with no new price, on Today's scan (mockups/partial-on-pages-v3.html, 1, 2 and 8). They leave the ranking
 * and are listed under it with the day of their last price. The line at the top counts them, and opens the same names.
 */

/** Names drawn before the rest are asked for. */
const FIRST = 6;
const ACROSS = 11;

/** "Price from 24 Dec": the day of the last price Lyra has. */
export function lastPriceWords(day: string | null): string {
  return day ? `Price from ${noYear(day)}` : 'No price yet';
}

export function UpToDateLine({ late, of, onOpen }: { late: number; of: number; onOpen: () => void }) {
  const words = (
    <>
      <Clock3 aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0" />
      <span><b className="font-semibold text-ink">{upToDate({ late, of })}</b> up to date</span>
    </>
  );
  const look = 'flex min-h-11 w-fit items-center gap-[8px] text-sub text-ink-2';
  if (late === 0) return <p data-up-to-date className={look}>{words}</p>;
  return (
    <button type="button" data-up-to-date aria-haspopup="dialog" onClick={onOpen} className={`${look} hover:text-ink`}>
      {words}
      <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
    </button>
  );
}

function Rows({ names, title }: { names: readonly LateName[]; title?: string }) {
  const [all, setAll] = useState(false);
  const left = names.length - FIRST;
  return (
    <>
      <ListCard title={title}>
        {(all ? names : names.slice(0, FIRST)).map((name) => (
          <TickerRow key={name.symbol} symbol={name.symbol} company={name.companyName} sub={lastPriceWords(name.priceDay)} href={`/tickers/${encodeURIComponent(name.symbol)}`} prefetch={false} />
        ))}
      </ListCard>
      {!all && left > 0 ? <Action quiet wide onClick={() => setAll(true)}>{`${formatNumber(left, 0)} more`}</Action> : null}
    </>
  );
}

export function NotRanked({ names }: { names: readonly LateName[] }) {
  return (
    <section data-not-ranked aria-label="Not ranked" className="grid gap-[12px]">
      <Rows names={names} title={`Not ranked, ${formatNumber(names.length, 0)}`} />
    </section>
  );
}

/** A square a name: filled with a new price, an outline without. The words beside it say the same. */
function Squares({ late, of }: { late: number; of: number }) {
  return (
    <svg role="img" aria-label={`${upToDate({ late, of })} squares filled`} viewBox={`0 0 ${ACROSS * 10} ${Math.ceil(of / ACROSS) * 10}`} className="w-[112px] shrink-0 max-[359px]:w-[88px]">
      {Array.from({ length: of }, (_, i) => {
        const [x, y] = [(i % ACROSS) * 10, Math.floor(i / ACROSS) * 10];
        return i < of - late
          ? <rect key={i} data-square="new" x={x + 1} y={y + 1} width={8} height={8} rx={2} className="fill-series-1" />
          : <rect key={i} data-square="late" x={x + 1.5} y={y + 1.5} width={7} height={7} rx={2} className="fill-none stroke-ink-3" strokeWidth={1} />;
      })}
    </svg>
  );
}

/** `of` is null when there is no count to give, as on an old scan: the names are listed and nothing is said of the rest. */
export function LateSheet({ open, names, of, onClose }: { open: boolean; names: readonly LateName[]; of: number | null; onClose: () => void }) {
  const late = names.length;
  return (
    <Sheet open={open} title={of === null ? `Not ranked, ${formatNumber(late, 0)}` : `${upToDate({ late, of })} up to date`} onClose={onClose}>
      <div className="grid gap-[12px]">
        {of === null ? null : (
          <div className="flex items-center gap-[16px]">
            <Squares late={late} of={of} />
            <p className="min-w-0 text-body text-ink-2">Each square is a US name Lyra scores.</p>
          </div>
        )}
        <Rows names={names} />
        <p className="text-sub text-ink-3">{late === 1 ? 'It comes back by itself when its price arrives.' : 'They come back by themselves when their prices arrive.'}</p>
      </div>
    </Sheet>
  );
}
