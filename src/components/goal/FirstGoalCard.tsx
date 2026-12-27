import { Flag } from 'lucide-react';
import { NoGoalYet } from '@/components/goal/NoGoal';

/**
 * The way to a first goal, right under Your portfolio on Home (first-goal-v3.html). It goes once a goal is saved, and
 * the goal card takes its place. Someone signed out is told on Home's one account line that an account keeps a goal.
 * Solo keeps none, so it never draws this.
 */
export function FirstGoalCard({ quiet = false }: { /** Another button on Home already holds the gradient. */ quiet?: boolean }) {
  return (
    <section data-first-goal aria-label="Your first goal" className="terminal-panel rounded-panel">
      <NoGoalYet icon={Flag} line="Set a goal and Lyra measures each day against it" quiet={quiet} wide />
    </section>
  );
}
