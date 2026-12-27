import type { SignalRow } from '@/types/scanner';
import { boundsOf, ruleRow, type StrategyRule } from '@/lib/strategy';
import { formatSignedNumber, formatSignedPercent } from '@/lib/format';

/**
 * A rule set's rules as practice-strategy-lab-b-v3.html draws them. A rule with a figure on a scale is a band, with a
 * mark where each matching name sits. A rule that is only a direction keeps its words and gains a small line. Any
 * other rule keeps its words. Placing and wording only: which names match is `matchStrategy`'s.
 */

/** The fields whose scale has two fixed ends. */
const FIXED: Partial<Record<keyof SignalRow, [number, number]>> = { rsi: [0, 100], score: [0, 100] };
const AVERAGES: Array<keyof SignalRow> = ['priceVsSma20', 'priceVsSma50', 'priceVsSma200'];

/** A name's own figure for a rule, as printed beside its ticker ("41", "+6.2%", "1.7x"). */
function figureWords(field: keyof SignalRow, value: number): string {
  switch (field) {
    case 'rsi':
    case 'score':
      return String(Math.round(value));
    case 'volumeRatio':
      return `${value.toFixed(1)}x`;
    case 'rsiDelta':
      return formatSignedNumber(value, 1);
    default:
      return formatSignedPercent(value);
  }
}

/**
 * The scale a rule is drawn on, wide enough for the rule and for every matching name's figure (`reach`, the
 * furthest of them from nought), so no mark is ever moved to fit. null: no scale suits the rule.
 */
function scaleOf(rule: StrategyRule, low: number | null, high: number | null, reach: number): [number, number] | null {
  const fixed = FIXED[rule.field];
  if (fixed) return fixed;
  const far = (...sizes: number[]) => Math.max(reach, ...sizes.map(Math.abs));
  // Within 10% of the low is a third of the track, as the drawing has it.
  if (rule.field === 'distanceFromLow') return high === null ? null : [0, far(high * 3)];
  if (rule.field === 'volumeRatio') return [0, far(3, (low ?? high ?? 0) * 2)];
  if (AVERAGES.includes(rule.field)) {
    const end = far(20, (low ?? 0) * 2, (high ?? 0) * 2);
    return [-end, end];
  }
  if (rule.field === 'rsiDelta' && low !== null && high !== null) {
    const end = far(low * 3, high * 3);
    return [-end, end];
  }
  return null;
}

export type RuleBand = {
  field: keyof SignalRow;
  /** The rule in one line: "RSI between 30 and 50". */
  words: string;
  /** Where the band starts and ends on its scale, each 0 to 1. */
  from: number;
  to: number;
  /** Where each matching name sits on the scale, 0 to 1. */
  marks: number[];
  /** What sits in the band: "ADBE 41", "6 names", "No names", or "Not checked" with no scan. */
  figure: string;
};

/** One line for a rule: what it checks, then what it needs ("Price within 12% of its 60-day low"). */
export function ruleWords(rule: StrategyRule): string {
  const { name, value } = ruleRow(rule);
  return `${name} ${value.charAt(0).toLowerCase()}${value.slice(1)}`;
}

/**
 * The rule as a band with the matching names marked on it, or null when it has no figure on a scale (a direction,
 * a setup state). `checked` is false when no scan was read: the band is drawn and says so, with no marks.
 */
export function ruleBand(rule: StrategyRule, matches: SignalRow[], checked: boolean): RuleBand | null {
  if (rule.operator === 'eq' || rule.operator === 'ne') return null;
  const { low, high } = boundsOf(rule);
  const placed = matches.flatMap((signal) => {
    const value = signal[rule.field];
    return typeof value === 'number' && Number.isFinite(value) ? [{ symbol: signal.symbol, value }] : [];
  });
  const scale = scaleOf(rule, low, high, Math.max(0, ...placed.map((name) => Math.abs(name.value))));
  if (!scale) return null;
  const [start, end] = scale;
  const share = (value: number) => (value - start) / (end - start);
  const figure = !checked
    ? 'Not checked'
    : placed.length === 0
      ? 'No names'
      : placed.length === 1
        ? `${placed[0].symbol} ${figureWords(rule.field, placed[0].value)}`
        : `${placed.length} names`;
  return {
    field: rule.field,
    words: ruleWords(rule),
    from: low === null ? 0 : share(low),
    to: high === null ? 1 : share(high),
    marks: placed.map((name) => share(name.value)),
    figure,
  };
}

/** A rule that is only a direction ("RSI rising"): which way, for the small line beside its words. null for any other. */
export function ruleDirection(rule: StrategyRule): 'up' | 'down' | null {
  if (rule.field !== 'rsiDelta' && rule.field !== 'histDelta') return null;
  if (rule.operator === 'eq' || rule.operator === 'ne') return null;
  const { low, high } = boundsOf(rule);
  if (low === 0 && high === null) return 'up';
  if (high === 0 && low === null) return 'down';
  return null;
}

/** The small line a direction draws: a dip and then a climb, or the same turned over. A picture of the word, not of any name's figures. */
export const DIRECTION_LINE: Record<'up' | 'down', number[]> = {
  up: [27, 16, 8, 12, 24, 39, 50, 65, 77],
  down: [73, 84, 92, 88, 76, 61, 50, 35, 23],
};
