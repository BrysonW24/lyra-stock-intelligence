import { Flag } from 'lucide-react';
import { SKELETON } from '@/components/phone/Figure';
import { ListCard, PlainRow } from '@/components/ScreenKit';
import { getUserConstraints } from '@/lib/ai/user-context';
import { goalState, type GoalState } from '@/lib/first-goal';
import { formatWholeMoney } from '@/lib/format';
import { formatRate } from '@/lib/goal';
import { monthWords } from '@/lib/goal-chart';
import { readSavedGoal } from '@/lib/goal-saved';

const NAME = 'Your goal';

/**
 * The goal's row on Account, right under who you are (first-goal-v3.html). With none saved it opens Set a goal; once
 * saved it shows the amount, or the rate, and opens Your goal. A goal that could not be read is never "Not set yet".
 * Someone signed out sees no more than that: Create a free account is the button right above it.
 * Solo keeps no goal, so it has no row.
 */
export function GoalRow({ goal }: { goal: GoalState }) {
  if (goal.state === 'solo') return null;
  const row =
    goal.state === 'saved' ? (
      <PlainRow
        icon={Flag}
        name={NAME}
        strong
        value={goal.goal.kind === 'yearly_rate' ? `${formatRate(goal.goal.targetValue)} a year` : formatWholeMoney(goal.goal.targetValue, goal.goal.currency)}
        second={goal.goal.targetDate ? `By ${monthWords(goal.goal.targetDate)}` : undefined}
        href="/goal"
        chevron
      />
    ) : goal.state === 'figure' ? (
      <PlainRow icon={Flag} name={NAME} strong value={goal.currency ? formatWholeMoney(goal.amount, goal.currency) : goal.amount.toLocaleString('en-US')} second="Add a date to see the road to it" href="/goal/set" chevron />
    ) : goal.state === 'unread' ? (
      <PlainRow icon={Flag} name={NAME} second="Could not be read just now" href="/goal" chevron />
    ) : (
      <PlainRow icon={Flag} name={NAME} value="Not set yet" href="/goal/set" chevron />
    );
  return <ListCard label={NAME}>{row}</ListCard>;
}

/** The row for whoever is asking, read on the server so it is never drawn as "Not set yet" and then changed. */
export async function AccountGoalRow() {
  const [saved, money] = await Promise.all([readSavedGoal(), getUserConstraints().catch(() => ({ unread: true }))]);
  return <GoalRow goal={goalState({ saved, money, solo: false })} />;
}

/** The row's place while the goal is read: its name, and an outline where the amount goes. */
export function GoalRowPending() {
  return (
    <section aria-label={NAME} aria-busy="true" className="terminal-panel rounded-panel px-4">
      <div className="flex min-h-[52px] items-center gap-3 py-1.5">
        <span data-skeleton aria-hidden className={`h-[36px] w-[36px] shrink-0 ${SKELETON}`} />
        <span className="min-w-0 flex-1 text-[16px] font-semibold leading-6 text-ink">{NAME}</span>
        <span data-skeleton aria-hidden className={`h-[20px] w-[88px] shrink-0 ${SKELETON}`} />
      </div>
    </section>
  );
}
