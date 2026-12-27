/**
 * The pretend money a practice account starts with, and when a person may change it: until its first pretend trade or
 * order, even an order that ended with nothing bought. Results are counted from it, so a new amount would rewrite them. Drawn in
 * mockups/pretend-trade, "What do you want to start with?". It opens from Practice, never in front of a first buy: that
 * stays two taps (ruled 27 Dec 2026). Pure, so the sheet and the server hold a person to the same amounts.
 */
import { amountsIn } from '@/lib/edge/costs';
import { currencyWords, wholeMoneyNamed } from '@/lib/money-named';

/** From the smallest pretend trade, since an account under it could never buy anything. */
export function openingRange(currency: string): { least: number; most: number } {
  const least = amountsIn(currency)[0]!;
  return { least, most: least * 20_000 };
}

export function openingAllowed(amount: number, currency: string): boolean {
  const { least, most } = openingRange(currency);
  return Number.isInteger(amount) && amount >= least && amount <= most;
}

/** "8,000" as a number. Null for anything that is not a whole amount this account could start with. */
export function readOpening(text: string, currency: string): number | null {
  const plain = text.replace(/[\s,]/g, '');
  return /^\d{1,12}$/.test(plain) && openingAllowed(Number(plain), currency) ? Number(plain) : null;
}

export type OpeningChange = 'changed' | 'started' | 'not_allowed' | 'no_currency' | 'unread' | 'not_saved' | 'unsure';

const range = (currency: string) => {
  const { least, most } = openingRange(currency);
  return `${wholeMoneyNamed(least, currency)} to ${wholeMoneyNamed(most, currency)}`;
};

export const OPENING = {
  row: { name: 'Change what you start with', second: 'Until your first pretend trade or order' },
  title: 'What do you want to start with?',
  lines: ['This is pretend money.', 'Pick an amount close to what you would really use.'],
  label: (currency: string) => `Amount in ${(currencyWords(currency) ?? currency).replace(/ \(.*$/, '')}`,
  fixed: "You can't change this after your first pretend trade or order.",
  wrong: (currency: string) => `Enter a whole amount from ${range(currency)}.`,
  button: (amount: number | null, currency: string) => (amount === null ? 'Start with this amount' : `Start with ${wholeMoneyNamed(amount, currency)}`),
  foot: 'No real money and no real orders.',
  done: (amount: number, currency: string) => `You start with ${wholeMoneyNamed(amount, currency)}`,
  /** On Practice, in place of the row that changes it. */
  started: (amount: number, currency: string) => `You started with ${wholeMoneyNamed(amount, currency)}, and that can't be changed now.`,
  /** For an account at the usual amount, which is not the reader's own cash. True as well for someone who picked it. */
  usual: (amount: number, currency: string) => `A practice account starts at ${wholeMoneyNamed(amount, currency)} unless you have enough cash saved or pick an amount before your first pretend trade or order.`,
} as const;

/** Why the amount was not changed, as the sheet shows it. */
export const OPENING_REFUSED: Record<Exclude<OpeningChange, 'changed'>, string> = {
  started: 'Your practice account has had a pretend trade or order, so what you start with stays as it is.',
  not_allowed: 'Nothing was changed because a practice account cannot start with that amount.',
  no_currency: 'Nothing was changed because Lyra needs your currency before it can open your practice account.',
  unread: 'Nothing was changed because Lyra could not read your practice account, so try again.',
  not_saved: 'Nothing was changed because Lyra could not save the amount, so try again.',
  unsure: 'Lyra cannot tell if the amount was saved, so check it on your practice account before you try again.',
};
