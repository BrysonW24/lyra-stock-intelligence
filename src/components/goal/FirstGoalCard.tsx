import { Flag } from 'lucide-react';
import { NoGoalYet } from '@/components/goal/NoGoal';

/**
 * The way to a first goal, right under Your portfolio on Home (first-goal-v3.html). It goes once a goal is saved, and
 * the goal card takes its place. Someone signed out is told what keeps a goal. Solo keeps none, so it never draws this.
 */
export function FirstGoalCard({ signedOut = false, quiet = false }: { signedOut?: boolean; /** Another button on Home already holds the gradient. */ quiet?: boolean }) {
  return (
    <section data-first-goal aria-label="Your first goal" className="terminal-panel rounded-panel">
      {signedOut ? (
        <NoGoalYet icon={Flag} line="Set a goal, and a free account keeps it" button="Create a free account" href="/auth/signup" quiet />
      ) : (
        <NoGoalYet icon={Flag} line="Set a goal and Lyra measures each day against it" quiet={quiet} />
      )}
    </section>
  );
}
