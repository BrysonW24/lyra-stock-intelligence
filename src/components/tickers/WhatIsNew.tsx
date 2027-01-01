import { Suspense } from 'react';
import { HeadlineRow, ListCard } from '@/components/ScreenKit';
import { TryAgain } from '@/components/TryAgain';
import { againstWords, reportWords } from '@/components/filings/changes-words';
import { readNewestCompared, type ComparedReport } from '@/components/tickers/read-compared';
import { dotsFor, readDoing } from '@/components/tickers/read-doing';
import { readDotItems } from '@/components/tickers/read-dot-items';
import { eventsNow, readEvents, type EventsRead } from '@/components/tickers/read-events';
import { readFiledNote, readNewRows, readRowsWithResults, resultsMayCome } from '@/components/tickers/read-new';
import type { NewItem } from '@/components/tickers/what-is-new';
import { writtenDay } from '@/lib/local-day';

/**
 * "What is new" as mockups/ticker-v3.html draws it (frame 1f): one dated list, newest first. Each row is what
 * happened (a contract says what was bought), its kind, buyer and day under it, the amount at the end where the source gave one, and it opens the
 * filing or the award on its source's own site. The words wrap and none are cut, and a contract's
 * amount goes on the small line, so its words have the full width. Kit pieces only.
 *
 * The drawn kinds read today: an insider's purchase, a US government contract, and a scanned US name's latest results,
 * deals and funding. `numbers` is the dot on the price line each
 * row starts with, by the row's id: a row without one keeps the space, and with none at all the rows start at the edge. "Everything older" ends the
 * card when the full list has something this card does not, and opens that list. `compared` is the newest report set
 * against the one a year before: a row under the dated ones that opens what changed in it, or
 * that says it could not be checked, with or without other rows, and then the card ends with Try again. `foot` is a quiet note under the last row. A card with no row is left out, whatever the note.
 */
export function WhatIsNewCard({ items, numbers = {}, olderHref, compared, foot }: { items: readonly NewItem[]; numbers?: Record<string, number>; olderHref?: string; compared?: ComparedReport | null | 'unread'; foot?: string[] }) {
  if (items.length === 0 && !olderHref && !compared) return null;
  const numbered = items.some((item) => numbers[item.id] !== undefined);
  return (
    <div data-testid="ticker-what-is-new">
      <ListCard title="What is new" foot={foot} actions={compared === 'unread' ? <TryAgain /> : undefined}>
        {items.map((item) => (
          <HeadlineRow key={item.id} number={numbered ? numbers[item.id] ?? null : undefined} title={item.title} meta={item.meta} href={item.href} external whole valueUnder={item.kind === 'contract'} value={item.value} valueNote={item.value ? item.valueNote : undefined} />
        ))}
        {compared === 'unread' ? (
          <HeadlineRow number={numbered ? null : undefined} title="What changed in its reports" meta="Lyra could not check this just now." whole />
        ) : compared ? (
          <HeadlineRow
            number={numbered ? null : undefined}
            title={`What changed in its ${reportWords(compared.form)}`}
            meta={`SEC filing, ${writtenDay(compared.filed)} · against ${againstWords(compared.form)}`}
            href={`/filings/${compared.accession}/changes`}
            whole
          />
        ) : null}
        {olderHref ? <HeadlineRow number={numbered ? null : undefined} title="Everything older" href={olderHref} /> : null}
      </ListCard>
    </div>
  );
}

/**
 * Reads the name's sourced items when the page is opened and draws the card. Nothing is stored. The read is
 * for US names; any other name has none. A read of those rows that does not come back gives none:
 * the read does not say which of the two happened. The read of its compared reports does say, and so does the card. When the daily closes do not come back the rows have no numbers.
 * A name whose accounts were not kept shows its other rows at once, and its results join them when the page has read them.
 */
export async function WhatIsNew({ symbol }: { symbol: string }) {
  const [items, more, all, note, compared] = await Promise.all([readNewRows(symbol), resultsMayCome(symbol), readEvents(symbol).catch(() => null), readFiledNote(symbol), readNewestCompared(symbol)]);
  const olderHref = olderPage(symbol, items, all);
  const numbers = items.length ? dotsFor(symbol, ...(await Promise.all([readDoing(symbol), readDotItems(symbol).catch(() => items)]))).rows : {};
  const card = <WhatIsNewCard items={items} numbers={numbers} olderHref={olderHref} compared={compared} foot={note ?? undefined} />;
  return more ? <Suspense fallback={card}><WithResults symbol={symbol} numbers={numbers} olderBefore={olderHref} compared={compared} note={note} /></Suspense> : card;
}

/**
 * The line was numbered before these results were read, so they join with no dot and the other rows keep their numbers.
 * The next view has them from the start, with a dot when SEC's time for the report is known. Older quarters came with
 * them, so the full list is looked at again. When that second look fails, in whole or in part, the first answer stands:
 * the row never goes away because a read did not come back.
 */
async function WithResults({ symbol, numbers, olderBefore, compared, note }: { symbol: string; numbers: Record<string, number>; olderBefore?: string; compared: ComparedReport | null | 'unread'; note: string[] | null }) {
  const items = await readRowsWithResults(symbol);
  const all = await eventsNow(symbol).catch(() => null);
  const sure = all !== null && all.failed.length === 0 && !all.old;
  return <WhatIsNewCard items={items} numbers={numbers} olderHref={olderPage(symbol, items, all) ?? (sure ? undefined : olderBefore)} compared={compared} foot={note ?? undefined} />;
}

/** The page of every event, when it has something this card does not. */
function olderPage(symbol: string, items: readonly NewItem[], all: EventsRead | null): string | undefined {
  const shown = new Set(items.map((item) => item.id));
  return all?.items.some((item) => !shown.has(item.id)) ? `/tickers/${encodeURIComponent(symbol)}/events` : undefined;
}
