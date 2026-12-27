import { Plus, type LucideIcon } from 'lucide-react';
import { Action, EmptyState } from '@/components/ScreenKit';

interface NoGoalProps {
  icon?: LucideIcon;
  line?: string;
  second?: string;
  button?: string;
  href?: string;
  /** Another button on the page already holds the gradient. */
  quiet?: boolean;
  /** The button runs the width of the card, as first-goal-v3.html draws Home's. */
  wide?: boolean;
  /** A quiet link under the button. */
  link?: { label: string; href: string };
}

export function NoGoalYet({ icon = Plus, line = 'Set a goal to see the road to it', second, button = 'Set a goal', href = '/goal/set', quiet = false, wide = false, link }: NoGoalProps) {
  return <EmptyState icon={icon} line={line} second={second} action={<Action href={href} quiet={quiet} wide={wide}>{button}</Action>} link={link} />;
}

/** A goal belongs to an account: Solo keeps none, and the sample is nobody's. */
export function NoAccountGoal({ solo }: { solo: boolean }) {
  return (
    <section className="terminal-panel rounded-panel">
      {solo ? (
        <NoGoalYet line="Solo keeps no goal." button="Back to Home" href="/" quiet />
      ) : (
        <NoGoalYet line="Sign in to set a goal" second="A free account keeps it" button="Sign in" href="/auth/login" link={{ label: 'Create a free account', href: '/auth/signup' }} />
      )}
    </section>
  );
}
