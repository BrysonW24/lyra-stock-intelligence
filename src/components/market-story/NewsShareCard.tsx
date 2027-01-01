'use client';

import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { ICON, TextAction } from '@/components/ScreenKit';
import { RowButton } from '@/components/ScreenKitOpen';
import { dayLabel } from '@/lib/local-day';
import { namesInWords, newsShareLine, newsShareScale, USUAL_DAYS, type NewsShare, type NewsShareRow } from '@/lib/market-story/news-share';
import { panelClass } from '@/lib/ui';

/**
 * "What the news was about" on /story, as theme-news-share-v3.html draws it: each theme's share of the session's stories as
 * a bar, with a mark where its usual share sits. A share says what was written, never whether it was good or bad, so nothing
 * is green or red. Pressing a row opens what is behind it.
 */
const WORDS = 'text-sub leading-[1.4] text-ink-2';
const stories = (count: number) => `${count} ${count === 1 ? 'story' : 'stories'}`;

function Row({ row, scale }: { row: NewsShareRow; scale: number }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const { label, share, usual, mostlyOne } = row;
  return (
    <li data-theme-share={row.theme} className={`relative min-h-[44px] px-[16px] pb-[12px] pt-[8px] ${open ? 'bg-well' : ''}`}>
      <RowButton label={`${label}: ${share}% of stories${usual === null ? '' : `, usually ${usual}%`}`} expanded={open} controls={id} onClick={() => setOpen((was) => !was)} />
      {/* The bar is positioned, so it would lie over the row's button: a press goes through it. */}
      <div aria-hidden className="pointer-events-none">
        <div className="flex items-baseline gap-[8px] pb-[4px] text-body text-ink">
          <span className="font-semibold">{label}</span>
          <span className="ml-auto text-small text-ink-3">{usual === null ? '' : `usually ${usual}%`}</span>
          <span className="min-w-[40px] text-right font-semibold tabular-nums">{share}%</span>
          <ChevronDown size={ICON.small} strokeWidth={ICON.stroke} className={`shrink-0 self-center text-ink-3 ${open ? 'rotate-180' : ''}`} />
        </div>
        <div className="relative h-[18px]">
          <span className="absolute inset-x-0 top-[4px] h-[10px] rounded-[3px] bg-line" />
          {share > 0 ? <span data-share-bar className={`absolute left-0 top-[4px] h-[10px] min-w-[2px] rounded-[3px] ${row.unclassified ? 'bg-ink-3' : 'bg-series-1'}`} style={{ width: `${(share * 100) / scale}%` }} /> : null}
          {usual === null ? null : <span data-usual-mark className="absolute inset-y-0 w-[2px] -translate-x-1/2 bg-ink" style={{ left: `${(usual * 100) / scale}%` }} />}
        </div>
      </div>
      {mostlyOne && !open ? <p className="pt-[4px] text-small text-ink-2">Mostly one company: {mostlyOne.name}</p> : null}
      <div id={id} hidden={!open} className={`gap-[4px] pt-[8px] ${WORDS} ${open ? 'grid' : 'hidden'}`}>
        <p className="font-semibold text-ink">{stories(row.stories)}</p>
        {mostlyOne ? <p>{mostlyOne.stories} of them name <b className="font-semibold text-ink">{mostlyOne.name}</b>, so this is mostly one company.</p> : null}
        {usual === null ? null : <p>The usual share is the average of the last {USUAL_DAYS} trading days.</p>}
      </div>
    </li>
  );
}

/** Why no usual share is drawn. Null when one is, or when the part that was not read has already said it. */
function noUsualYet(news: NewsShare): string | null {
  if (news.part || news.rows.some((row) => row.usual !== null)) return null;
  // Early days are compared only with other early days, and 20 of those take years.
  if (news.early) return 'The market closed early this day, so there is no usual share to compare with.';
  return `${news.compared} of ${USUAL_DAYS} trading days kept.\nThe usual share shows at ${USUAL_DAYS}.`;
}

export function NewsShareCard({ news, onRetry }: { news: NewsShare | 'unreadable'; onRetry: () => void }) {
  const title = <h2 className="px-[16px] pb-[4px] pt-[12px] text-body font-[650] text-ink">What the news was about</h2>;
  if (news === 'unreadable') {
    return (
      <section aria-label="What the news was about" className={panelClass}>
        {title}
        <div className="px-[16px] pb-[8px]">
          <p className={WORDS}>The news could not be read just now.</p>
          <TextAction label="Try again" onClick={onRetry} />
        </div>
      </section>
    );
  }
  const { rows, part } = news;
  const line = newsShareLine(rows);
  const scale = newsShareScale(rows);
  const waiting = noUsualYet(news);
  const came = `These shares are of the ${stories(news.stories)} that came.`;
  return (
    <section aria-label="What the news was about" className={`${panelClass} overflow-hidden`}>
      {title}
      <p className="px-[16px] text-small text-ink-3">{dayLabel(news.day)}, to the US close</p>
      {part ? (
        <div className={`px-[16px] pt-[8px] ${WORDS}`}>
          <p>Some news was not read{part.unread.length ? `: ${namesInWords(part.unread)}` : ''}.</p>
          {rows.length ? <p>{came}</p> : null}
        </div>
      ) : null}
      {rows.length === 0 ? (
        <p className={`px-[16px] pb-[12px] pt-[8px] ${WORDS}`}>No stories were kept for this day.</p>
      ) : (
        <>
          {line ? <p data-news-line className="text-balance px-[16px] pt-[8px] text-title font-bold leading-[1.25] text-ink">{line}</p> : null}
          <p aria-hidden className="flex items-center gap-[8px] px-[16px] pt-[12px] text-small text-ink-2">
            <span className="h-[8px] w-[14px] rounded-[2px] bg-series-1" />
            Share of stories
            {rows.some((row) => row.usual !== null) ? (
              <>
                <span className="ml-[12px] h-[14px] w-[2px] bg-ink" />
                Usual share
              </>
            ) : null}
          </p>
          <ul className="pt-[8px]">
            {rows.map((row) => <Row key={row.theme} row={row} scale={scale} />)}
          </ul>
          {waiting ? <p className={`whitespace-pre-line px-[16px] pt-[8px] ${WORDS}`}>{waiting}</p> : null}
          <p className="px-[16px] pb-[12px] pt-[8px] text-small leading-[1.6] text-ink-3">Counts what was written, not money or price.</p>
        </>
      )}
    </section>
  );
}
