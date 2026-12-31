/**
 * The Form 4 codes that are not a purchase or a sale, in plain words - pure, safe for the browser.
 *
 * SEC's own list of transaction codes (the Form 4 instructions, General Instruction 8). P and S are left out on
 * purpose: those are trades, read in ./form4.ts, and nothing here may be added to them.
 */
export const FORM4_CODES: Readonly<Record<string, string>> = {
  A: 'Grant or award',
  C: 'Conversion of another security',
  D: 'Returned to the company',
  E: 'Short option expired',
  F: 'Withheld for tax or an exercise price',
  G: 'Gift',
  H: 'Long option expired',
  I: 'Discretionary plan transaction',
  J: 'Other, explained in the filing',
  K: 'Equity swap',
  L: 'Small acquisition',
  M: 'Option exercise or award conversion',
  O: 'Out-of-the-money option exercise',
  U: 'Tendered in a change of control',
  V: 'Reported early by choice',
  W: 'Will or inheritance',
  X: 'In-the-money option exercise',
  Z: 'Voting trust',
};

export interface Form4Other {
  filed: string;
  url: string;
  /** Null when the form gives no day, or one after it was filed. */
  date: string | null;
  /** SEC's letter, as written. */
  code: string;
  /** Null for a letter SEC's list does not have. */
  meaning: string | null;
  direction: 'in' | 'out' | null;
  shares: number | null;
}

const number = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 2 });

/** One line for each code and direction. Shares are added up only when every line gives a count. */
export function otherForm4Lines(other: readonly Form4Other[]): string[] {
  const groups = new Map<string, Form4Other[]>();
  for (const line of other) {
    const key = `${line.code}:${line.direction ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), line]);
  }
  return [...groups.values()].map((lines) => {
    const { code, meaning, direction } = lines[0]!;
    const total = lines.every(({ shares }) => shares !== null) ? lines.reduce((sum, { shares }) => sum + shares!, 0) : null;
    const shares = total === null ? 'share count not given' : `${number.format(total)} ${total === 1 ? 'share' : 'shares'}${direction === 'in' ? ' received' : direction === 'out' ? ' given up' : ''}`;
    return `${meaning ?? 'Code not in SEC’s list'} (${code}): ${shares}`;
  });
}
