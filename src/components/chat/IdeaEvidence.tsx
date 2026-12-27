import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { GoalBars, LimitsRow } from '@/components/goal/GoalBars';
import { TickerLogo } from '@/components/TickerLogo';
import { GroupLabel, PlainRow, TickerRow } from '@/components/ScreenKit';
import type { IdeaAnswer } from '@/lib/ai/idea-question';

/** "+0.7% on Wednesday" as "+0.7% Wed": at 320 the long day left too little room for the ticker. An older day keeps its date. */
const besideAName = (move: string) => move.replace(/ on (\w{3})\w*day$/, ' $1').replace(/ on /, ' ');

/**
 * The rows of an answer about one name (mockups/v3-review/ai-and-loop, rows 3 and 5): the name with its price and move,
 * then what speaks for it and against it, each with its source, then what it would mean for the reader's goal. For an `AnswerCard`'s `rows`, so it is list items.
 */
export function IdeaEvidence({ idea }: { idea: IdeaAnswer }) {
  return (
    <>
      <TickerRow symbol={idea.symbol} company={idea.company} value={idea.price} sub={besideAName(idea.move.text)} subTone={idea.move.tone} />
      {idea.groups.map(({ label, lines }) => (
        <li key={label} className="pt-[12px]">
          <GroupLabel>{label}</GroupLabel>
          <ul aria-label={label}>
            {lines.map(({ fact, source }) => <PlainRow key={fact} name={fact} second={source} />)}
          </ul>
        </li>
      ))}
      {idea.goal ? (
        <li data-idea-goal className="pt-[12px]">
          <GroupLabel>For your goal</GroupLabel>
          <div className="mt-[8px]"><GoalBars size={idea.goal} /></div>
          <ul className="mt-[8px] border-t border-line"><LimitsRow /></ul>
        </li>
      ) : null}
      {idea.others ? (
        <li className="mt-[12px] border-t border-line">
          <Link href="/radar" prefetch={false} className="flex min-h-[56px] items-center gap-[12px] py-[6px]">
            <span className="flex shrink-0 gap-[6px]">{idea.others.symbols.map((symbol) => <TickerLogo key={symbol} symbol={symbol} size={36} drawn />)}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-ink">{idea.others.name}</span>{' '}
              <span className="block break-words text-sub text-ink-3">{idea.others.names}</span>
            </span>
            <ChevronRight size={16} aria-hidden className="shrink-0 text-ink-3" />
          </Link>
        </li>
      ) : null}
    </>
  );
}
