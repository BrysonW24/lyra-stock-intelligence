import { addDays, addMonths, formatRate, isDay, readGoal, valueAfter, VERY_HIGH_YEARLY_PCT, type GoalKind, type GoalPlan, type GoalRead } from '@/lib/goal';
import { formatWholeMoney, hasStrayComma } from '@/lib/format';
import { currencyMark, monthWords } from '@/lib/goal-chart';
import { MAX_GOAL_AMOUNT, MAX_GOAL_YEARS, MAX_YEARLY_RATE_PCT, type SavedGoal } from '@/lib/goal-input';
import type { GoalNow } from '@/lib/goal-now';

/** What "Set a goal" makes of the four boxes (goal-setup-v3.html). Pure: the day is handed in. */

export interface GoalDraft {
  kind: GoalKind;
  /** The figure to reach, or the growth a year, as typed. */
  target: string;
  /** The day to reach it by, YYYY-MM-DD, as the day box gives it. Empty: no date. */
  by: string;
  haveNow: string;
  addMonthly: string;
}

/** Nothing typed yet. */
export const EMPTY_DRAFT: GoalDraft = { kind: 'amount', target: '', by: '', haveNow: '', addMonthly: '' };

/** What the boxes open on, and the small lines under them about the filled Have now. */
export interface GoalStart {
  initial: GoalDraft;
  haveNowNote: string | null;
  haveNowFrom: string | null;
}

export type DraftErrors = Partial<Record<'target' | 'by' | 'haveNow' | 'addMonthly', string>>;

export type DraftRead =
  /** Not enough typed yet to say anything. `errors` are the boxes typed wrongly. */
  | { state: 'waiting'; errors: DraftErrors }
  /** The boxes hold a goal. `read` is what it needs; one with no date can be saved and has no path. */
  | { state: 'plan'; plan: GoalPlan; read: GoalRead };

/** "A$250,000", "250,000" or "1.5" as a number to the cent. Null when it is not one, as "350,50" is not A$35,050. */
export function parseAmount(text: string): number | null {
  if (hasStrayComma(text)) return null;
  const plain = text.trim().replace(/^[A-Z]{0,3}\s?[$£€¥]?\s*/i, '').replace(/,/g, '');
  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(plain)) return null;
  const value = Number(plain);
  return value <= MAX_GOAL_AMOUNT ? value : null;
}

/** An amount as the boxes show it: "A$250,000". */
export const amountTyped = (value: number, currency: string): string => `${currencyMark(currency)}${value.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

/** A box once the reader leaves it, written the way the others are. What can't be read is left as typed. */
export function tidyBox(box: 'target' | 'by' | 'haveNow' | 'addMonthly', draft: GoalDraft, currency: string): string {
  const text = draft[box];
  if (box === 'by') return text;
  const rate = box === 'target' && draft.kind === 'yearly_rate';
  const value = parseAmount(rate ? text.replace(/%\s*$/, '') : text);
  return value === null ? text : rate ? `${value}%` : amountTyped(value, currency);
}

/** The first and last day the calendar offers: from tomorrow, to as far ahead as the save takes. */
export const goalDays = (today: string): { min: string; max: string } => ({ min: addDays(today, 1)!, max: addMonths(today, MAX_GOAL_YEARS * 12)! });

/** The four boxes as a goal starting on `today`, in the account's own currency. */
export function readDraft(draft: GoalDraft, today: string, currency: string): DraftRead {
  const errors: DraftErrors = {};
  const rate = draft.kind === 'yearly_rate';
  const targetValue = parseAmount(rate ? draft.target.replace(/%\s*$/, '') : draft.target);
  if (draft.target.trim() && !(targetValue && (!rate || targetValue <= MAX_YEARLY_RATE_PCT))) {
    errors.target = rate ? `Enter a rate up to ${MAX_YEARLY_RATE_PCT}, like 8.` : 'Enter an amount, like 250,000.';
  }
  const targetDate = draft.by || null;
  if (targetDate) {
    const { min, max } = goalDays(today);
    if (!isDay(targetDate)) errors.by = 'Choose a whole day, like 30 Jun 2034.';
    else if (targetDate < min) errors.by = 'Choose a later day.';
    else if (targetDate > max) errors.by = `Choose a day in the next ${MAX_GOAL_YEARS} years.`;
  }
  const amount = (text: string) => (text.trim() ? parseAmount(text) : 0);
  const startAmount = amount(draft.haveNow);
  const monthlyAddition = amount(draft.addMonthly);
  if (startAmount === null) errors.haveNow = 'Enter an amount, or 0.';
  if (monthlyAddition === null) errors.addMonthly = 'Enter an amount, or 0.';
  if (Object.keys(errors).length || !targetValue || startAmount === null || monthlyAddition === null) return { state: 'waiting', errors };
  const plan: GoalPlan = { kind: draft.kind, targetValue, targetDate, startAmount, startDate: today, monthlyAddition, currency };
  return { state: 'plan', plan, read: readGoal(plan) };
}

/** Two figures, never above the value: 208,000 is 200,000. */
function tidyDown(value: number): number {
  const unit = 10 ** Math.max(0, Math.floor(Math.log10(value)) - 1);
  return Math.floor(value / unit) * unit;
}

export interface LowerWay {
  name: string;
  second: string;
  yearlyPct: string;
  /** What tapping it types into the boxes. */
  fill: Partial<GoalDraft>;
}

const LATER_YEARS = [1, 2, 3, 4, 5, 10, 15, 20, 25, 30, 40, 50];

/** For a figure that needs a very high rate: the first later date, and the figure for the same date, that do not. */
export function waysToLower(plan: GoalPlan): LowerWay[] {
  if (plan.kind !== 'amount' || plan.targetDate === null) return [];
  const read = readGoal(plan);
  if (!(read.veryHigh || read.status === 'out_of_range') || read.months === null) return [];
  const money = (value: number) => formatWholeMoney(value, plan.currency);
  const ways: LowerWay[] = [];
  for (const years of LATER_YEARS) {
    const targetDate = addMonths(plan.targetDate, years * 12)!;
    const later = readGoal({ ...plan, targetDate });
    if (later.yearlyPct === null || later.veryHigh || targetDate > addMonths(plan.startDate, MAX_GOAL_YEARS * 12)!) continue;
    ways.push({ name: `${monthWords(targetDate)} instead`, second: `Same ${money(plan.targetValue)}`, yearlyPct: formatRate(later.yearlyPct), fill: { by: targetDate } });
    break;
  }
  const targetValue = tidyDown(valueAfter(plan.startAmount, plan.monthlyAddition, VERY_HIGH_YEARLY_PCT, read.months));
  const smaller = targetValue > 0 ? readGoal({ ...plan, targetValue }) : null;
  if (smaller?.status === 'needs' && !smaller.veryHigh && smaller.yearlyPct !== null) {
    ways.push({ name: `${money(targetValue)} instead`, second: 'Same date', yearlyPct: formatRate(smaller.yearlyPct), fill: { target: amountTyped(targetValue, plan.currency) } });
  }
  return ways;
}

export interface PathPoint {
  /** How far along, 0 to 1. */
  at: number;
  /** Where the steady path is. */
  path: number;
  /** The reader's own money by then. */
  paidIn: number;
}

/** The path and the reader's own money along it, or null when the goal has no path to draw. */
export function pathPoints({ plan, read }: { plan: GoalPlan; read: GoalRead }): PathPoint[] | null {
  if (read.yearlyPct === null || !read.months || read.endAmount === null) return null;
  const { months, yearlyPct } = read;
  const count = Math.min(40, Math.max(2, Math.ceil(months)));
  return Array.from({ length: count + 1 }, (_, i) => {
    const month = (months * i) / count;
    return { at: i / count, path: valueAfter(plan.startAmount, plan.monthlyAddition, yearlyPct, month), paidIn: plan.startAmount + plan.monthlyAddition * Math.floor(month + 1e-9) };
  });
}

/** The boxes as they open: the saved goal, or what the account already knows. An amount not known is left blank. */
export function draftFrom({ goal, currency, haveNow, monthly, figure }: { goal: SavedGoal | null; currency: string; haveNow: GoalNow | null; monthly: number | null; /** The older goal amount with no date. */ figure: number | null }): GoalDraft {
  // A goal kept in a currency the account no longer uses can't fill boxes in the new one.
  const kept = goal && goal.currency === currency ? goal : null;
  const have = haveNow && !haveNow.empty ? Math.round(haveNow.amount) : (kept?.startAmount ?? null);
  // Nothing added each month is an empty box, which is how the reader left it.
  const add = kept ? kept.monthlyAddition : monthly;
  const target = kept ? kept.targetValue : goal ? null : figure;
  const typed = (value: number) => amountTyped(value, currency);
  return { kind: kept?.kind ?? 'amount', target: target ? (kept?.kind === 'yearly_rate' ? `${target}%` : typed(target)) : '', by: goal?.targetDate ?? '', haveNow: have === null ? '' : typed(have), addMonthly: add && add > 0 ? typed(add) : '' };
}
