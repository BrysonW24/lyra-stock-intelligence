'use client';

import { FactSource } from '@/components/FactSource';
import { SOURCED_FACTS, type SourcedFact } from '@/lib/finance-facts';
import { localDayIso } from '@/lib/local-day';
import { splitSentences } from '@/lib/sentences';

const DAY_MS = 86_400_000;

/**
 * The day's place in the list, the same for everyone on the same day: one step a day, so a full turn of the list
 * repeats nothing.
 */
export function tipIndexFor(day: string, count: number): number {
  const at = Date.parse(`${day}T00:00:00Z`);
  return count > 0 && Number.isFinite(at) ? Math.floor(at / DAY_MS) % count : 0;
}

/** The day's fact, or null when the list is empty. */
export function tipFor(day: string, facts: readonly SourcedFact[] = SOURCED_FACTS): SourcedFact | null {
  return facts[tipIndexFor(day, facts.length)] ?? null;
}

/**
 * "Fact of the day" (learn-nudges-v3.html, frame 2): what Home's lesson card turns to once the day's lesson is done.
 * One fact a day from the built-in list, whole, with the page it was checked against as a link. Only a fact that has
 * such a page is ever shown, and there is no "next": one a day. A fact of two sentences keeps both, each on its own
 * line; none is cut to fit. With no such fact there is no card.
 */
export function SimpleTip() {
  const fact = tipFor(localDayIso(new Date()));
  if (!fact) return null;
  return (
    <section aria-label="Fact of the day" className="terminal-panel rounded-panel">
      <h2 className="px-[16px] pb-[4px] pt-[12px] text-body font-[650] text-ink">Fact of the day</h2>
      <div className="grid gap-[8px] px-[16px] pb-[16px] pt-[4px]">
        <div data-tip className="space-y-1 text-body leading-snug text-ink">
          {splitSentences(fact.body).map((sentence) => (
            <p key={sentence}>{sentence}</p>
          ))}
        </div>
        <p className="flex flex-wrap items-center gap-x-1 text-small text-ink-3">
          <span>Source:</span>
          <FactSource fact={fact} />
        </p>
      </div>
    </section>
  );
}
