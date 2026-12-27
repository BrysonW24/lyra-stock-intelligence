import type { ReactNode } from 'react';
import { Spark, lineRangeWords, type LineRange } from '@/components/ScreenKitCharts';

/**
 * A card of companies whose rows carry a 30-day line, as the version 3 drawings of Explore draw one: its name, then
 * what the lines show, said once ("Lines show 30 days, -10% to +30%"). The words keep a row of their own while there is
 * no line, so nothing moves when the lines arrive. The kit drops the small line under 360px wide, and these words go
 * with it. `lines` is false for a list that will never have any.
 */
export function LinedList({ title, label, lines, drawn, range, head, more, children }: { title: string; /** The list's own name for a screen reader, where the title says only its order. */ label?: string; lines: boolean; /** At least one line has arrived. */ drawn: boolean; range: LineRange | null; /** What orders the list, between its name and its rows. */ head?: ReactNode; /** One last row that leads on from the list, under a line of its own. It is not one of the list's names. */ more?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="terminal-panel rounded-panel px-4">
      <h2 className="pt-[12px] text-body font-[650] text-ink">{title}</h2>
      {lines ? (
        <p data-lines-span aria-hidden={drawn ? undefined : true} className="text-xs text-ink-3 first-letter:uppercase max-[359px]:hidden">
          {drawn ? (
            <>
              <span className="max-[374px]:hidden">lines show </span>30 days{range ? <span data-lines-range>{`, ${lineRangeWords(range)}`}</span> : null}
            </>
          ) : (
            '\u00a0'
          )}
        </p>
      ) : null}
      {head ? <div className="pb-[4px] pt-[8px]">{head}</div> : null}
      <ul aria-label={label} className={more ? undefined : '[&>li:last-child]:rounded-b-panel'}>{children}</ul>
      {more ? <ul className="border-t border-line [&>li:last-child]:rounded-b-panel">{more}</ul> : null}
    </section>
  );
}

/** A row's 30-day line in room of its own, kept while the line is read and where a name has none. */
export function LineRoom({ values, range }: { values: Array<number | null> | undefined; range: LineRange | null }) {
  return (
    <span data-line-room className="flex h-[24px] w-[44px] shrink-0 max-[359px]:hidden">
      {values ? <Spark values={values} range={range} /> : null}
    </span>
  );
}
