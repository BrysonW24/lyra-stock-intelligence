import type { SavedGoal } from '@/lib/goal-input';
import type { SavedGoalRead } from '@/lib/goal-saved';

/**
 * What Home and Account say about the reader's goal, worked out once so the two never differ.
 * `none` is only ever a read that came back empty. A read that failed is `unread`, never "no goal".
 * `figure` is the older goal amount kept with the settings, which has no date.
 */
export type GoalState =
  | { state: 'solo' | 'signed_out' | 'unread' | 'none' }
  | { state: 'figure'; amount: number; currency: string | null }
  | { state: 'saved'; goal: SavedGoal };

interface GoalMoney {
  goalTargetAmount?: number | null;
  baseCurrency?: string | null;
  goalUnread?: boolean;
  unread?: boolean;
  fromProfile?: boolean;
}

/** Whether the settings that keep the older goal amount could not be read. */
export const figureNotRead = (money: GoalMoney | null): boolean => Boolean(money?.goalUnread || (money?.unread && !money.fromProfile));

export function goalState({ saved, money, solo }: { saved: SavedGoalRead; money: GoalMoney | null; solo: boolean }): GoalState {
  if (solo) return { state: 'solo' };
  if (saved.state === 'saved') return { state: 'saved', goal: saved.goal };
  if (saved.state !== 'none') return { state: saved.state };
  if (figureNotRead(money)) return { state: 'unread' };
  const amount = money?.goalTargetAmount ?? 0;
  return amount > 0 ? { state: 'figure', amount, currency: money?.baseCurrency ?? null } : { state: 'none' };
}
